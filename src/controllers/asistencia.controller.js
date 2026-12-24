import Asistencia from "../models/asistencia.js";
import Personal from "../models/personal.js";
import Maquina from "../models/maquina.js";
import Obra from "../models/obra.js";
import ServiceMaquina from "../models/serviceMaquina.js";
import { validarHorometro } from "../helpers/horometro.js";

// Todo lo que necesita la pantalla de Asistencia en una sola llamada.
// Antes eran 5 requests en paralelo, y contra una función serverless eso puede
// levantar varias instancias frías a la vez (cada una con su arranque y su
// conexión). Con una sola request se paga un arranque, no cinco.
export const obtenerDatosPantalla = async (req, res) => {
  try {
    const { anio, mes } = req.query;

    let filtroFecha = {};
    if (anio) {
      if (mes !== undefined) {
        const mesNum = Number(mes) + 1;
        const desde = `${anio}-${String(mesNum).padStart(2, "0")}`;
        const hasta =
          mesNum === 12 ? `${Number(anio) + 1}-01` : `${anio}-${String(mesNum + 1).padStart(2, "0")}`;
        filtroFecha = { fecha: { $gte: desde, $lt: hasta } };
      } else {
        filtroFecha = { fecha: { $gte: `${anio}`, $lt: `${Number(anio) + 1}` } };
      }
    }

    // Solo los campos que usan la grilla y la planilla del día.
    const [personal, maquinas, obras, services, asistencia] = await Promise.all([
      Personal.find({}).select("nombre fechaAlta activo fechaDesactivado semanal").lean(),
      Maquina.find({}).select("maquina").sort({ createdAt: -1 }).lean(),
      Obra.find({ estado: "En curso" }).select("nombreobra estado").lean(),
      ServiceMaquina.find({ horometro: { $ne: null } })
        .select("maquina horometro fecha tipo")
        .populate("maquina", "maquina")
        .lean(),
      Asistencia.find(filtroFecha).sort({ fecha: -1 }).lean(),
    ]);

    res.status(200).json({ personal, maquinas, obras, services, asistencia });
  } catch (error) {
    console.error("Error en obtenerDatosPantalla:", error);
    res.status(500).json({ msg: "Error al obtener los datos de asistencia", detalle: error.message });
  }
};

export const obtenerAsistencia = async (req, res) => {
  try {
    const { fecha, anio, mes, desde, hasta, soloHorometros, soloCompensar, soloVacaciones } = req.query;
    // Solo los días con obra "Vacaciones" hasta el fin de `anio` (todos los
    // años anteriores incluidos): [{ fecha, personal, observaciones }]. La
    // página de Vacaciones los usa para los días tomados y para arrastrar lo
    // pendiente de un año al siguiente.
    if (soloVacaciones === "true") {
      const filtroAnio = anio ? { fecha: { $lt: `${Number(anio) + 1}` } } : {};
      const docs = await Asistencia.aggregate([
        { $match: { ...filtroAnio, "registros.obra": { $regex: "^\\s*vacaciones\\s*$", $options: "i" } } },
        { $unwind: "$registros" },
        { $match: { "registros.obra": { $regex: "^\\s*vacaciones\\s*$", $options: "i" } } },
        {
          $project: {
            _id: 0,
            fecha: 1,
            personal: "$registros.personal",
            observaciones: "$registros.observaciones",
          },
        },
        { $sort: { fecha: 1 } },
      ]);
      return res.status(200).json(docs);
    }
    // Solo los registros con "Compensar" activado, de toda la historia:
    // [{ fecha, registros: [{ personal, entra, sale, ausente, observaciones }] }]. Es lo
    // que usa la solapa "Horas compensadas" del resumen semanal. Un
    // día ausente compensa la jornada completa; la media falta no compensa.
    if (soloCompensar === "true") {
      const compensados = {
        $filter: {
          input: { $ifNull: ["$registros", []] },
          as: "r",
          cond: {
            $and: [
              { $eq: ["$$r.compensar", true] },
              { $ne: ["$$r.mediaFalta", true] },
            ],
          },
        },
      };
      const docs = await Asistencia.aggregate([
        { $match: { registros: { $elemMatch: { compensar: true } } } },
        {
          $project: {
            _id: 0,
            fecha: 1,
            registros: {
              $map: {
                input: compensados,
                as: "r",
                in: { personal: "$$r.personal", entra: "$$r.entra", sale: "$$r.sale", ausente: "$$r.ausente", observaciones: "$$r.observaciones" },
              },
            },
          },
        },
        { $sort: { fecha: 1 } },
      ]);
      return res.status(200).json(docs);
    }
    // Solo las lecturas de horómetro de toda la historia: [{ fecha, registros:
    // [{ maquina, horometro }] }]. Es lo único que usa Service de máquinas, y
    // bajar la asistencia completa pesaba ~500KB.
    if (soloHorometros === "true") {
      const conHorometro = {
        $filter: {
          input: { $ifNull: ["$registros", []] },
          as: "r",
          // Vale tanto si el horómetro quedó guardado como texto o como número.
          cond: {
            $and: [
              { $ne: [{ $ifNull: ["$$r.horometro", null] }, null] },
              { $ne: ["$$r.horometro", ""] },
            ],
          },
        },
      };
      const docs = await Asistencia.aggregate([
        // Días con al menos un registro con horómetro ($elemMatch: un $nin
        // directo sobre el array descartaría el día si algún registro no lo tiene).
        { $match: { registros: { $elemMatch: { horometro: { $nin: [null, ""] } } } } },
        {
          $project: {
            _id: 0,
            fecha: 1,
            registros: {
              $map: { input: conHorometro, as: "r", in: { maquina: "$$r.maquina", horometro: "$$r.horometro" } },
            },
          },
        },
        { $sort: { fecha: -1 } },
      ]);
      return res.status(200).json(docs);
    }
    if (fecha) {
      const doc = await Asistencia.findOne({ fecha }).lean();
      return res.status(200).json(doc || null);
    }
    // Rango de fechas (ej. una semana) en una sola consulta. Las fechas son
    // strings ISO "YYYY-MM-DD", así que la comparación lexicográfica es correcta.
    if (desde && hasta) {
      const docs = await Asistencia.find({ fecha: { $gte: desde, $lte: hasta } })
        .sort({ fecha: 1 })
        .lean();
      return res.status(200).json(docs);
    }
    let filtro = {};
    if (anio) {
      // Rango por prefijo de fecha (usa el índice de `fecha`, a diferencia del
      // $regex que forzaba scan). Las fechas son "YYYY-MM-DD", comparación léxica.
      if (mes !== undefined) {
        const mesNum = Number(mes) + 1;
        const desde = `${anio}-${String(mesNum).padStart(2, "0")}`;
        const hasta = mesNum === 12
          ? `${Number(anio) + 1}-01`
          : `${anio}-${String(mesNum + 1).padStart(2, "0")}`;
        filtro = { fecha: { $gte: desde, $lt: hasta } };
      } else {
        filtro = { fecha: { $gte: `${anio}`, $lt: `${Number(anio) + 1}` } };
      }
    }
    const docs = await Asistencia.find(filtro).sort({ fecha: -1 }).lean();
    res.status(200).json(docs);
  } catch (error) {
    res.status(500).json({ msg: "Error al obtener asistencia", detalle: error.message });
  }
};

export const guardarAsistencia = async (req, res) => {
  try {
    const { fecha, registros } = req.body;

    // El horómetro nunca puede retroceder. Se valida cada máquina cargada en la
    // planilla contra lo que ya hay registrado hasta esa fecha (sin contar el
    // día que se está guardando, que es el que se reemplaza).
    const porMaquina = new Map();
    (registros || []).forEach((r) => {
      const nombre = (r?.maquina || "").trim();
      const valor = Number(r?.horometro);
      if (!nombre || !r?.horometro || Number.isNaN(valor) || valor <= 0) return;
      const previo = porMaquina.get(nombre.toLowerCase());
      // Si el mismo día tiene varias filas de la misma máquina, alcanza con
      // validar la menor: si esa pasa, las demás también.
      if (previo == null || valor < previo.valor) porMaquina.set(nombre.toLowerCase(), { nombre, valor });
    });

    if (porMaquina.size > 0) {
      const errores = (
        await Promise.all(
          [...porMaquina.values()].map((m) =>
            validarHorometro({
              maquinaNombre: m.nombre,
              valor: m.valor,
              fecha,
              excluirFechaAsistencia: fecha,
            })
          )
        )
      ).filter(Boolean);

      if (errores.length > 0) {
        return res.status(400).json({ msg: errores.join("\n") });
      }
    }

    let doc = await Asistencia.findOne({ fecha });
    if (doc) {
      doc.registros = registros;
      doc.markModified("registros");
      await doc.save();
    } else {
      doc = new Asistencia({ fecha, registros });
      await doc.save();
    }

    res.status(200).json({ msg: "Asistencia guardada", data: doc });
  } catch (error) {
    console.error("Error en guardarAsistencia:", error);
    res.status(500).json({ msg: "Error al guardar asistencia", detalle: error.message });
  }
};

export const eliminarAsistencia = async (req, res) => {
  try {
    await Asistencia.findByIdAndDelete(req.params.id);
    res.status(200).json({ msg: "Asistencia eliminada" });
  } catch (error) {
    res.status(500).json({ msg: "Error al eliminar asistencia", detalle: error.message });
  }
};

export const eliminarAsistenciaPorFecha = async (req, res) => {
  try {
    const { fecha } = req.params;
    const [anio, mes, dia] = fecha.split("-");
    const diaNum = parseInt(dia, 10);
    // Acepta "2026-05-03" y "2026-05-3" (con o sin zero-padding)
    const regex = new RegExp(`^${anio}-${mes}-0?${diaNum}$`);
    const doc = await Asistencia.findOne({ fecha: regex });
    if (!doc) {
      return res.status(404).json({ msg: "No se encontró asistencia para esa fecha", fecha });
    }
    await Asistencia.findByIdAndDelete(doc._id);
    res.status(200).json({ msg: "Asistencia eliminada", fecha: doc.fecha });
  } catch (error) {
    res.status(500).json({ msg: "Error al eliminar asistencia", detalle: error.message });
  }
};

export const eliminarPersonalDeAsistencias = async (req, res) => {
  try {
    const { nombre, desde } = req.query;
    if (!nombre) return res.status(400).json({ msg: "Falta el nombre" });

    const filtroDoc = desde ? { fecha: { $gte: desde } } : {};
    const result = await Asistencia.updateMany(
      filtroDoc,
      { $pull: { registros: { personal: { $regex: new RegExp(`^${nombre.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`, "i") } } } }
    );

    res.status(200).json({ msg: `Personal eliminado de ${result.modifiedCount} planillas`, modificados: result.modifiedCount });
  } catch (error) {
    console.error("Error en eliminarPersonalDeAsistencias:", error);
    res.status(500).json({ msg: "Error al eliminar personal de asistencias", detalle: error.message });
  }
};
