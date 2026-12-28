/**
 * GET /api/uso-vercel (14/12/2026): lo consumido en Vercel en los últimos 30
 * días contra los límites del plan gratis (Hobby), y el tamaño de las bases
 * de este proyecto contra los 512 MB de MongoDB Atlas. Es el recuadro de la
 * página Pendientes, copiado de la tarjeta del Tablero de La Martina.
 * Solo Nacho (403 para el resto).
 *
 * El plan gratis no tiene mes de facturación: los límites se miden sobre los
 * últimos 30 días corridos, y si uno se pasa esa función se pausa hasta que
 * se cumplan 30 días. El uso es de toda la cuenta de Vercel, no solo de Lepa.
 *
 * Lee la API de uso de Vercel (/v2/usage?type=requests) con VERCEL_TOKEN, un
 * token creado en vercel.com › Account Settings › Tokens. Sin el token, o si
 * Vercel falla, viene errorVercel y las bases igual. VERCEL_TEAM_ID cambia la cuenta.
 *
 * Active CPU (4 horas) no sale por esta API: se mira en Settings › Usage.
 *
 * Los 512 MB son del cluster del proyecto Sistema Lepa en Atlas: se suman
 * dbSistemaGestionLEPA y dbTareasMantenimiento. Para ese límite cuentan los
 * datos sin comprimir MÁS los índices (docs de Atlas, Free Cluster Limits),
 * así que se usa dataSize + indexSize. Ojo: lo que Atlas muestra como Logical
 * Data Size es solo dataSize (14/12/2026: 1,7 MB de datos + 2,8 de índices = 4,5).
 *
 * Cada dato viene también como estaba hace 7 días y en la fecha más vieja que
 * se compara (28/12/2026), igual que en el Tablero. Lo de Vercel se le pide a
 * la misma API, con los 30 días que terminaban en esa fecha. MongoDB no guarda
 * historial: se anota una medición por día en UsoBase al abrir el recuadro, y
 * la más vieja es la del 14/12/2026.
 *
 * → { desde, hasta, actualizado, fechas: { hace7, viejo },
 *     recursos: [{ id, nombre, usado, limite, unidad, hace7, viejo }],
 *     bases: [{ nombre, usado }],
 *     base: { nombre, usado, limite, unidad, hace7, viejo }, errorVercel? }
 *   En recursos, hace7 y viejo son el número usado; en base, { fecha, usado }.
 *   Null si no hay dato.
 */
import mongoose from "mongoose";
import UsoBase from "../models/usoBase.js";

const TEAM_ID = process.env.VERCEL_TEAM_ID || "team_tARSQiVbxvV1G9C5kpqOEg1G";
const DIAS = 30;
const BASES = ["dbSistemaGestionLEPA", "dbTareasMantenimiento"];

// Los del plan Hobby (vercel.com/docs/plans/hobby, 14/12/2026).
const LIMITES = {
  pedidos: 1_000_000,
  transferencia: 100, // GB
  invocaciones: 1_000_000,
  memoria: 360, // GB-hora
};
const LIMITE_BASE_MB = 512;

const UN_DIA = 24 * 60 * 60 * 1000;
// La fecha vieja contra la que se compara lo de Vercel, la misma del Tablero.
const FECHA_VIEJA = "2026-12-01";
// La primera medición de las bases de Lepa: 1,7 MB de datos + 2,8 de índices.
const BASE_VIEJA = { fecha: "2026-12-14", usado: 4.5 };

// "AAAA-MM-DD" en Argentina.
const diaArgentina = (fecha) =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }).format(fecha);

// Igual que en Cheques: se reconoce por el nombre de usuario.
const esNacho = (usuario) =>
  String(usuario?.usuario || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .includes("nacho");

// El tamaño de cada base en MB; la que no se pueda leer queda afuera.
const tamanioBases = async () => {
  const bases = await Promise.all(
    BASES.map(async (nombre) => {
      try {
        const s = await mongoose.connection.client.db(nombre).stats();
        return { nombre, usado: (s.dataSize + s.indexSize) / 1e6, datos: s.dataSize / 1e6, indices: s.indexSize / 1e6 };
      } catch {
        return null;
      }
    })
  );
  return bases.filter(Boolean);
};

// La medición de hace 7 días; si ese día no se midió, la última anterior, a
// lo sumo una semana más vieja. Null si no hay o no se pudo leer.
const baseHace7 = async (ahora) => {
  try {
    const dia = (n) => diaArgentina(new Date(ahora.getTime() - n * UN_DIA));
    const m = await UsoBase.findOne({ _id: { $lte: dia(7), $gte: dia(14) } }).sort({ _id: -1 }).lean();
    return m ? { fecha: m._id, usado: m.usado } : null;
  } catch {
    return null;
  }
};

// Anota la medición de hoy. Solo si se leyeron todas las bases: un total
// incompleto arruinaría la comparación. Si falla, el recuadro se muestra igual.
const anotarBase = async (ahora, bases) => {
  if (bases.length !== BASES.length) return;
  const usado = bases.reduce((t, b) => t + b.usado, 0);
  await UsoBase.updateOne({ _id: diaArgentina(ahora) }, { $set: { usado } }, { upsert: true }).catch(() => null);
};

// Lo que dice Vercel de los 30 días que terminan en `hasta`.
const pedirUso = async (token, hasta) => {
  const desde = new Date(hasta.getTime() - DIAS * UN_DIA);
  const url =
    `https://api.vercel.com/v2/usage?teamId=${TEAM_ID}&type=requests` +
    `&from=${desde.toISOString()}&to=${hasta.toISOString()}`;
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  return { ok: r.ok, status: r.status, cuerpo: await r.json().catch(() => ({})) };
};

// Los recursos de una fecha pasada, o null si Vercel falla o no tiene datos.
const usoPasado = async (token, hasta) => {
  try {
    const { ok, cuerpo } = await pedirUso(token, hasta);
    return ok && Array.isArray(cuerpo.data) && cuerpo.data.length ? resumirUso(cuerpo.data) : null;
  } catch {
    return null;
  }
};

// Vercel actualiza el uso cada tanto: se guarda una hora para no consultarlo
// en cada visita a Pendientes.
const UNA_HORA = 60 * 60 * 1000;
let guardado = null;

// La suma de los días de /v2/usage, como la muestra el recuadro.
const resumirUso = (dias) => {
  const suma = (campo) => dias.reduce((t, d) => t + (Number(d[campo]) || 0), 0);
  return [
    { id: "pedidos", nombre: "Pedidos", usado: suma("request_hit_count") + suma("request_miss_count"), limite: LIMITES.pedidos, unidad: "" },
    {
      id: "transferencia",
      nombre: "Transferencia",
      usado: (suma("bandwidth_outgoing_bytes") + suma("bandwidth_incoming_bytes")) / 1e9,
      limite: LIMITES.transferencia,
      unidad: "GB",
    },
    {
      id: "invocaciones",
      nombre: "Llamadas al back",
      usado:
        suma("function_invocation_successful_count") +
        suma("function_invocation_error_count") +
        suma("function_invocation_timeout_count"),
      limite: LIMITES.invocaciones,
      unidad: "",
    },
    {
      id: "memoria",
      nombre: "Memoria",
      usado:
        suma("function_execution_successful_gb_hours") +
        suma("function_execution_error_gb_hours") +
        suma("function_execution_timeout_gb_hours"),
      limite: LIMITES.memoria,
      unidad: "GB-h",
    },
  ];
};

export const usoVercel = async (req, res) => {
  try {
    if (!esNacho(req.usuario)) return res.status(403).json({ msg: "Solo Nacho puede ver el uso." });
    if (guardado && Date.now() - guardado.en < UNA_HORA) return res.json(guardado.datos);

    const token = process.env.VERCEL_TOKEN;
    const hasta = new Date();
    const desde = new Date(hasta.getTime() - DIAS * UN_DIA);
    const hasta7 = new Date(hasta.getTime() - 7 * UN_DIA);
    // Hasta el final de ese día, en hora argentina.
    const hastaViejo = new Date(`${FECHA_VIEJA}T23:59:59.999-03:00`);
    // Todo junto. Si Vercel falla las bases se muestran igual.
    const [vercel, hace7, viejo, bases, base7] = await Promise.all([
      token ? pedirUso(token, hasta) : { ok: false, sinToken: true },
      token ? usoPasado(token, hasta7) : null,
      token ? usoPasado(token, hastaViejo) : null,
      tamanioBases(),
      baseHace7(hasta),
    ]);
    await anotarBase(hasta, bases);
    const usadoEn = (recursos, id) => recursos?.find((r) => r.id === id)?.usado ?? null;

    const datos = {
      desde: desde.toISOString(),
      hasta: hasta.toISOString(),
      actualizado: vercel.cuerpo?.lastUpdate ?? null,
      fechas: { hace7: diaArgentina(hasta7), viejo: FECHA_VIEJA },
      recursos: vercel.ok
        ? resumirUso(Array.isArray(vercel.cuerpo.data) ? vercel.cuerpo.data : []).map((r) => ({
            ...r,
            hace7: usadoEn(hace7, r.id),
            viejo: usadoEn(viejo, r.id),
          }))
        : [],
      ...(!vercel.ok && {
        errorVercel: vercel.sinToken
          ? "Falta VERCEL_TOKEN en el back"
          : `Vercel respondió ${vercel.status}: ${vercel.cuerpo?.error?.message || "sin detalle"}`,
      }),
      bases,
      base: bases.length
        ? {
            nombre: "Bases de Lepa",
            usado: bases.reduce((t, b) => t + b.usado, 0),
            datos: bases.reduce((t, b) => t + b.datos, 0),
            indices: bases.reduce((t, b) => t + b.indices, 0),
            limite: LIMITE_BASE_MB,
            unidad: "MB",
            hace7: base7,
            viejo: BASE_VIEJA,
          }
        : null,
    };
    // Con error no se guarda: se vuelve a intentar en la próxima visita.
    if (vercel.ok && hace7 && viejo) guardado = { en: Date.now(), datos };
    res.json(datos);
  } catch (error) {
    res.status(500).json({ msg: error.message });
  }
};
