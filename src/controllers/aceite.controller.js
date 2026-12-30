import mongoose from "mongoose";
import Aceite from "../models/aceite.js";

// Posterior a hoy en Argentina (el servidor corre en UTC). La fecha del
// movimiento se guarda a las 00:00 UTC, así que se compara solo el día.
const esFechaFutura = (fecha) => {
  const d = new Date(fecha);
  if (!fecha || isNaN(d)) return false; // la falta de fecha la valida el modelo
  const hoy = new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" });
  return d.toISOString().slice(0, 10) > hoy;
};

// Un consumo cargado como "Ajuste" tiene que explicar el motivo.
const MSG_AJUSTE = "En un ajuste las observaciones son obligatorias";
const ajusteSinObservaciones = (maquina, observaciones) =>
  maquina === "Ajuste" && !(observaciones || "").trim();

// Los litros de un consumo van en positivo; solo un "Ajuste" puede ser negativo
// (como es una SALIDA, el negativo suma al stock).
const errorLitros = (maquina, litros) => {
  const n = Number(litros);
  if (!Number.isFinite(n) || n === 0) return "Los litros no pueden ser 0";
  if (n < 0 && maquina !== "Ajuste") return "Solo un ajuste puede tener litros negativos";
  return null;
};

export const listarAceites = async (req, res) => {
  try {
    const aceites = await Aceite.find();
    res.status(200).json(aceites);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al listar aceites" });
  }
};

// Aceites con stock en el límite o por debajo: alimenta la gota roja de aviso.
const STOCK_MINIMO = 50;
// Estos no miran el stock: avisan solo si se les prende la alarma a mano.
const ALARMA_MANUAL = /^\s*(grasa|hidr[aá]ulico\s*68)\b/i;

export const listarStockBajo = async (req, res) => {
  try {
    const bajos = await Aceite.aggregate([
      {
        $project: {
          tipo: 1,
          alarmaManual: 1,
          stock: {
            $round: [
              {
                $sum: {
                  $map: {
                    input: { $ifNull: ["$movimientos", []] },
                    as: "m",
                    in: {
                      $cond: [
                        { $eq: ["$$m.tipoMov", "INGRESO"] },
                        "$$m.litros",
                        { $multiply: ["$$m.litros", -1] },
                      ],
                    },
                  },
                },
              },
              2,
            ],
          },
        },
      },
      {
        $match: {
          $or: [
            { tipo: { $not: ALARMA_MANUAL }, stock: { $lte: STOCK_MINIMO } },
            { tipo: ALARMA_MANUAL, alarmaManual: true },
          ],
        },
      },
      { $sort: { tipo: 1 } },
    ]);
    res.status(200).json(bajos);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al consultar el stock de aceites" });
  }
};

export const crearAceite = async (req, res) => {
  try {
    const { tipo, marca, denominacion, uso } = req.body;
    const nuevoAceite = new Aceite({ tipo, marca, denominacion, uso });
    await nuevoAceite.save();
    res.status(201).json({ msg: "Aceite creado correctamente", aceite: nuevoAceite });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al crear el aceite" });
  }
};

export const registrarCompra = async (req, res) => {
  try {
    const { id } = req.params;
    const { fecha, proveedor, marca, cantidad, precio, observaciones } = req.body;
    if (esFechaFutura(fecha)) return res.status(400).json({ msg: "La fecha no puede ser futura" });

    const aceite = await Aceite.findById(id);
    if (!aceite) return res.status(404).json({ msg: "Aceite no encontrado" });

    aceite.movimientos.push({
      tipoMov: "INGRESO",
      fecha,
      proveedor,
      marca,
      litros: Number(cantidad),
      precio: Number(precio),
      observaciones,
    });
    await aceite.save();

    res.status(200).json({ msg: "Compra registrada correctamente", aceite });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al registrar la compra" });
  }
};

export const registrarConsumo = async (req, res) => {
  try {
    const { id } = req.params;
    const { fecha, litros, maquina, obra, observaciones } = req.body;
    if (esFechaFutura(fecha)) return res.status(400).json({ msg: "La fecha no puede ser futura" });
    if (ajusteSinObservaciones(maquina, observaciones)) return res.status(400).json({ msg: MSG_AJUSTE });
    const errLitros = errorLitros(maquina, litros);
    if (errLitros) return res.status(400).json({ msg: errLitros });

    const aceite = await Aceite.findById(id);
    if (!aceite) return res.status(404).json({ msg: "Aceite no encontrado" });

    aceite.movimientos.push({
      tipoMov: "SALIDA",
      fecha,
      litros: Number(litros),
      maquina,
      obra,
      observaciones,
    });
    await aceite.save();

    res.status(200).json({ msg: "Consumo registrado correctamente", aceite });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al registrar el consumo" });
  }
};

export const editarAceite = async (req, res) => {
  try {
    const { id } = req.params;
    const aceiteEditado = await Aceite.findByIdAndUpdate(id, req.body, { new: true });
    res.status(200).json({ msg: "Aceite actualizado", aceite: aceiteEditado });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al editar" });
  }
};

export const borrarAceite = async (req, res) => {
  try {
    await Aceite.findByIdAndDelete(req.params.id);
    res.status(200).json({ msg: "Aceite eliminado" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al borrar" });
  }
};

export const editarMovimiento = async (req, res) => {
  try {
    const { id, movId } = req.params;
    const { fecha, tipoAceite, proveedor, marca, cantidad, precio, maquina, obra, observaciones } = req.body;
    if (esFechaFutura(fecha)) return res.status(400).json({ msg: "La fecha no puede ser futura" });

    const aceite = await Aceite.findById(id);
    if (!aceite) return res.status(404).json({ msg: "Aceite no encontrado" });

    const mov = aceite.movimientos.id(movId);
    if (!mov) return res.status(404).json({ msg: "Movimiento no encontrado" });

    if (fecha) mov.fecha = fecha;
    if (proveedor !== undefined) mov.proveedor = proveedor;
    if (marca !== undefined) mov.marca = marca;
    if (cantidad !== undefined) mov.litros = Number(cantidad);
    if (precio !== undefined) mov.precio = Number(precio);
    if (maquina !== undefined) mov.maquina = maquina;
    if (obra !== undefined) mov.obra = obra;
    if (observaciones !== undefined) mov.observaciones = observaciones;
    if (ajusteSinObservaciones(mov.maquina, mov.observaciones)) return res.status(400).json({ msg: MSG_AJUSTE });
    const errLitros = mov.tipoMov === "SALIDA" ? errorLitros(mov.maquina, mov.litros) : null;
    if (errLitros) return res.status(400).json({ msg: errLitros });

    // Cambió el tipo de aceite: el movimiento pasa al otro aceite (mismo _id).
    // En una transacción, para que nunca quede en los dos ni en ninguno.
    if (tipoAceite && tipoAceite !== aceite.tipo) {
      const destino = await Aceite.findOne({ tipo: tipoAceite });
      if (!destino) return res.status(404).json({ msg: "No se encontró el tipo de aceite" });

      await mov.validate();
      const movido = mov.toObject();
      let actualizado;
      await mongoose.connection.transaction(async (session) => {
        const quitado = await Aceite.updateOne(
          { _id: aceite._id, "movimientos._id": mov._id },
          { $pull: { movimientos: { _id: mov._id } } },
          { session }
        );
        if (quitado.modifiedCount !== 1) throw new Error("El movimiento ya no está en el aceite de origen");
        actualizado = await Aceite.findByIdAndUpdate(
          destino._id,
          { $push: { movimientos: movido } },
          { new: true, session }
        );
        if (!actualizado) throw new Error("El aceite de destino ya no existe");
      });
      return res.status(200).json({ msg: "Movimiento actualizado", aceite: actualizado });
    }

    await aceite.save();
    res.status(200).json({ msg: "Movimiento actualizado", aceite });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al editar movimiento" });
  }
};

export const borrarMovimiento = async (req, res) => {
  try {
    const { id, movId } = req.params;

    const aceite = await Aceite.findById(id);
    if (!aceite) return res.status(404).json({ msg: "Aceite no encontrado" });

    aceite.movimientos.pull({ _id: movId });
    await aceite.save();

    res.status(200).json({ msg: "Movimiento eliminado", aceite });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al borrar movimiento" });
  }
};
