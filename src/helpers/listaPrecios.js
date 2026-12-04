import Precio from "../models/precio.js";
import Variable from "../models/variable.js";
import Personal from "../models/personal.js";
import ConsumoGasoil from "../models/consumoGasoil.js";

// ============================================================================
// Lista de precios de máquinas: se guarda sola
// ============================================================================
// La tabla de /precios se calcula en vivo con las variables (Sullair, dólar,
// gasoil), el valor hora del personal y los consumos / % de indirectos. Cada
// vez que cambia alguno de esos datos se llama a `registrarListaPrecios()`:
// recalcula la lista y, si algún precio cambió respecto de la última guardada,
// guarda una copia nueva (8 documentos Precio con el mismo nombre y fecha).
// Así el historial queda solo, buscable por fecha, y ya no hace falta el botón
// "Crear lista precios".
//
// IMPORTANTE: el cálculo es el mismo que hace el front en
// OPERACIONES/PreciosMaquinas/Precios.jsx. Si se cambia una fórmula, cambiarla
// en los dos lados.

// --- Valor hora del personal (copia de helpers/semanalUtils.js del front) ---
const HORAS_POR_JORNAL = 8;
const JORNALES_POR_DEFECTO = 5.5;

const semanalVigente = (semanal) => {
  if (Array.isArray(semanal)) {
    if (semanal.length === 0) return null;
    const ordenado = [...semanal].sort((a, b) =>
      String(a.fecha || "").localeCompare(String(b.fecha || ""))
    );
    return ordenado[ordenado.length - 1];
  }
  if (semanal != null && semanal !== "") return { valor: Number(semanal) || 0, cantJornales: 0 };
  return null;
};

const jornalesVigente = (semanal) => {
  const cant = Number(semanalVigente(semanal)?.cantJornales || 0);
  if (cant > 0) return cant;
  const conJornales = (Array.isArray(semanal) ? semanal : [])
    .map((s) => Number(s?.cantJornales || 0))
    .filter((c) => c > 0);
  return conJornales.length > 0 ? conJornales[0] : JORNALES_POR_DEFECTO;
};

const valorHora = (semanal) => {
  const valor = Number(semanalVigente(semanal)?.valor || 0);
  if (valor <= 0) return 0;
  const cant = jornalesVigente(semanal);
  return Math.round((valor / cant / HORAS_POR_JORNAL) * 100) / 100;
};

// --- Cálculo de la lista ---
const ultimoValor = (variables, nombre) => {
  const v = variables.find((x) => x.variable === nombre);
  if (!v) return 0;
  // Variables viejas (las Sullair) guardan el valor en un campo `valor` suelto,
  // fuera del schema, sin historial: igual que el front, se usa ese.
  if (!Array.isArray(v.historial) || v.historial.length === 0) return Number(v.valor) || 0;
  const ordenado = [...v.historial].sort((a, b) =>
    (a.fecha || "").localeCompare(b.fecha || "")
  );
  return Number(ordenado[ordenado.length - 1].valor) || 0;
};

export const calcularListaPrecios = async () => {
  const [variables, personal, consumoDoc] = await Promise.all([
    Variable.find().lean(),
    // Solo el personal activo entra en el costo de la mano de obra.
    Personal.find({ activo: { $ne: false } }, "semanal").lean(),
    ConsumoGasoil.findOne().lean(),
  ]);

  const consumos = consumoDoc?.consumos || [];
  const consumo = (maquina) => Number(consumos.find((c) => c.maquina === maquina)?.consumo) || 0;
  const porcIndirectos = Number(consumoDoc?.porcentajeIndirectos) || 0;

  const gasoil = ultimoValor(variables, "Gasoil");
  const dolar = ultimoValor(variables, "Dolar oficial venta");

  let promedioHora = 0;
  if (personal.length > 0) {
    promedioHora = personal.reduce((acc, p) => acc + valorHora(p.semanal), 0) / personal.length;
  }
  const comp3 = promedioHora + promedioHora * (porcIndirectos / 100);

  const sullair = (variable, consumoMaquina) => {
    const comp1 = (ultimoValor(variables, variable) * dolar) / 200;
    const comp2 = (consumo(consumoMaquina) * gasoil) / 8;
    return { completo: comp1 + comp2 + comp3, sinGasoil: comp1 + comp3 };
  };

  const pc200 = sullair("PC200 (Sullair)", "PC200");
  const retropala = sullair("Retropala (Sullair)", "John Deere");
  const pala = sullair("Pala (Sullair)", "Pala cargadora");

  const lista = [
    { maquina: "PC200", ...pc200, porcentajeTeorico: 100 },
    { maquina: "Retropala", ...retropala, porcentajeTeorico: 45 },
    { maquina: "Pala cargadora", ...pala, porcentajeTeorico: 70 },
    {
      maquina: "Motoniveladora",
      completo: pc200.completo * 0.75,
      sinGasoil: pc200.completo * 0.75 - (consumo("Motoniveladora") * gasoil) / 8,
      porcentajeTeorico: 75,
    },
    { maquina: "Camión batea", completo: pc200.completo * 0.6, sinGasoil: 0, porcentajeTeorico: 60 },
    { maquina: "Carretón grande", completo: pc200.completo * 3.85, sinGasoil: 0, porcentajeTeorico: 385 },
    { maquina: "Carretón chico", completo: gasoil * consumo("Carretón chico x km") * 50, sinGasoil: 0, porcentajeTeorico: 300 },
    { maquina: "Viaje batea", completo: gasoil * consumo("Viaje de batea x km") * 50, sinGasoil: 0, porcentajeTeorico: 5 },
  ];

  const redondear = (n) => Math.round((Number(n) || 0) * 100) / 100;
  return lista.map((m) => ({
    maquina: m.maquina,
    completo: redondear(m.completo),
    sinGasoil: redondear(m.sinGasoil),
    porcentajeTeorico: m.porcentajeTeorico,
    porcentajeReal: pc200.completo ? Number(((m.completo / pc200.completo) * 100).toFixed(0)) : 0,
  }));
};

// Última lista guardada (la de fecha más reciente), como mapa maquina → item.
const ultimaListaGuardada = async () => {
  const ultimo = await Precio.findOne({}, "nombre").sort({ fecha: -1, createdAt: -1 }).lean();
  if (!ultimo) return null;
  const items = await Precio.find({ nombre: ultimo.nombre }).lean();
  return new Map(items.map((i) => [i.maquina, i]));
};

const mismaLista = (guardada, nueva) =>
  !!guardada &&
  guardada.size === nueva.length &&
  nueva.every((n) => {
    const g = guardada.get(n.maquina);
    return (
      g &&
      Math.abs((Number(g.completo) || 0) - n.completo) < 0.01 &&
      Math.abs((Number(g.sinGasoil) || 0) - n.sinGasoil) < 0.01
    );
  });

// Nombre de la copia: fecha y hora argentinas, con segundos para que dos
// cambios seguidos no compartan nombre (el nombre agrupa los 8 documentos).
const nombreLista = (fecha) =>
  fecha.toLocaleString("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    hour12: false,
  });

// Recalcula y guarda una copia nueva si algún precio cambió. Nunca tira: un
// error acá no debe hacer fallar el guardado de la variable / personal /
// consumo que lo disparó. Devuelve true si guardó una lista nueva.
export const registrarListaPrecios = async () => {
  try {
    // En paralelo: son consultas independientes y esto corre antes de responder.
    const [nueva, guardada] = await Promise.all([calcularListaPrecios(), ultimaListaGuardada()]);
    if (mismaLista(guardada, nueva)) return false;

    const fecha = new Date();
    const nombre = nombreLista(fecha);
    await Precio.insertMany(nueva.map((m) => ({ ...m, nombre, fecha, automatica: true })));
    return true;
  } catch (error) {
    console.error("No se pudo registrar la lista de precios:", error);
    return false;
  }
};
