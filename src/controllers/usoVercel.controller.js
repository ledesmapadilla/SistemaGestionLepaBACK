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
 * → { desde, hasta, actualizado, recursos: [{ id, nombre, usado, limite, unidad }],
 *     bases: [{ nombre, usado }], base: { nombre, usado, limite, unidad }, errorVercel? }
 */
import mongoose from "mongoose";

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
    const desde = new Date(hasta.getTime() - DIAS * 24 * 60 * 60 * 1000);
    const url =
      `https://api.vercel.com/v2/usage?teamId=${TEAM_ID}&type=requests` +
      `&from=${desde.toISOString()}&to=${hasta.toISOString()}`;
    // Lo de Vercel y las bases, juntos. Si Vercel falla las bases se muestran igual.
    const [vercel, bases] = await Promise.all([
      token
        ? fetch(url, { headers: { Authorization: `Bearer ${token}` } }).then(async (r) => ({
            ok: r.ok,
            status: r.status,
            cuerpo: await r.json().catch(() => ({})),
          }))
        : { ok: false, sinToken: true },
      tamanioBases(),
    ]);

    const datos = {
      desde: desde.toISOString(),
      hasta: hasta.toISOString(),
      actualizado: vercel.cuerpo?.lastUpdate ?? null,
      recursos: vercel.ok ? resumirUso(Array.isArray(vercel.cuerpo.data) ? vercel.cuerpo.data : []) : [],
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
          }
        : null,
    };
    // Con error no se guarda: se vuelve a intentar en la próxima visita.
    if (vercel.ok) guardado = { en: Date.now(), datos };
    res.json(datos);
  } catch (error) {
    res.status(500).json({ msg: error.message });
  }
};
