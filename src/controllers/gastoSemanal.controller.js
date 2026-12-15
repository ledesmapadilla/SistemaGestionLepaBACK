import GastoSemanal from "../models/gastoSemanal.js";

export const obtenerGastoSemanal = async (req, res) => {
  try {
    const { semana } = req.query;
    if (semana) {
      const doc = await GastoSemanal.findOne({ semana }).lean();
      return res.status(200).json(doc || null);
    }
    const docs = await GastoSemanal.find().sort({ semana: -1 }).lean();
    res.status(200).json(docs);
  } catch (error) {
    res.status(500).json({ msg: "Error al obtener gastos semanales", detalle: error.message });
  }
};

// Anticipos a cuenta personal: extras de Gastos Semanales cargados con efecto
// "cuenta" (suman al semanal como un aumento y van en contra en Cuentas personal).
// ?anio=2026 → los del año, por la fecha del extra (o la semana si no tiene).
export const ANTICIPO_CUENTA = "cuenta";

export const listarAnticipos = async (req, res) => {
  try {
    const anio = String(req.query.anio || "").trim();
    if (!/^\d{4}$/.test(anio)) return res.status(400).json({ msg: "Falta el año (?anio=AAAA)" });

    const anticipos = await GastoSemanal.aggregate([
      { $match: { "registros.extras.descuentaAumenta": ANTICIPO_CUENTA } },
      { $unwind: "$registros" },
      { $unwind: "$registros.extras" },
      { $match: { "registros.extras.descuentaAumenta": ANTICIPO_CUENTA } },
      {
        $project: {
          _id: 0,
          semana: 1,
          personal: "$registros.personal",
          fecha: {
            $cond: [
              { $gt: [{ $strLenCP: { $ifNull: ["$registros.extras.fecha", ""] } }, 0] },
              "$registros.extras.fecha",
              "$semana",
            ],
          },
          monto: { $ifNull: ["$registros.extras.monto", 0] },
          detalle: { $ifNull: ["$registros.extras.detalle", ""] },
        },
      },
      { $match: { fecha: { $regex: `^${anio}-` } } },
      { $sort: { fecha: 1 } },
    ]);
    res.status(200).json(anticipos);
  } catch (error) {
    res.status(500).json({ msg: "Error al listar anticipos", detalle: error.message });
  }
};

export const guardarGastoSemanal = async (req, res) => {
  try {
    const { semana, registros, proveedores } = req.body;
    let doc = await GastoSemanal.findOne({ semana });
    if (doc) {
      if (registros !== undefined) {
        doc.registros = registros;
        doc.markModified("registros");
      }
      if (proveedores !== undefined) {
        doc.proveedores = proveedores;
        doc.markModified("proveedores");
      }
      await doc.save();
    } else {
      doc = new GastoSemanal({ semana, registros: registros || [], proveedores: proveedores || [] });
      await doc.save();
    }
    res.status(200).json({ msg: "Gasto semanal guardado", data: doc });
  } catch (error) {
    res.status(500).json({ msg: "Error al guardar gasto semanal", detalle: error.message });
  }
};
