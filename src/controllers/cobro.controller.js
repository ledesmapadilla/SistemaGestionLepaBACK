import mongoose from "mongoose";
import Cobro, { PROVEEDOR_FUERA } from "../models/cobro.js";
import Factura from "../models/factura.js";
import {
  recibidoCobro,
  imputadoCobro,
  usadoSaldoAFavor,
  saldoAFavorCliente,
} from "../helpers/saldoAFavor.js";

const pesos = (n) =>
  Number(n).toLocaleString("es-AR", { style: "currency", currency: "ARS" });

// Reglas de un cobro (alta o edición). Devuelve el mensaje de error o null.
// - Sin facturas es un anticipo: todo lo recibido queda a favor del cliente.
// - A una factura no se le imputa más que su saldo; el excedente queda a favor.
// - "Saldo a favor" solo paga facturas y no puede superar el disponible.
const validarCobro = async ({ cliente, mediosPago = [], pagos = [] }, excluirId = null) => {
  if (!cliente) return "El cliente es obligatorio";
  if (!mediosPago.length) return "Agregá al menos una forma de pago";
  if (mediosPago.some((m) => !m.medioPago || !(Number(m.monto) > 0)))
    return "Cada forma de pago necesita tipo y monto mayor a 0";
  if (pagos.some((p) => !p.factura || !(Number(p.montoCobrado) > 0)))
    return "Cada factura necesita un monto cobrado mayor a 0";

  const cobro = { mediosPago, pagos };
  const imputado = imputadoCobro(cobro);
  const usado = usadoSaldoAFavor(cobro);
  const recibido = recibidoCobro(cobro);

  if (!pagos.length && usado > 0)
    return "El saldo a favor solo se puede usar para cobrar facturas";
  if (usado > imputado + 0.01)
    return `El saldo a favor usado (${pesos(usado)}) supera lo imputado a facturas (${pesos(imputado)})`;
  if (recibido + usado < imputado - 0.01)
    return `Las formas de pago (${pesos(recibido + usado)}) no cubren lo imputado a facturas (${pesos(imputado)})`;

  if (pagos.length) {
    const ids = pagos.map((p) => new mongoose.Types.ObjectId(p.factura.toString()));
    const [facturas, cobrados] = await Promise.all([
      Factura.find({ _id: { $in: ids } }, "tipoFactura total numeroFactura").lean(),
      Cobro.aggregate([
        ...(excluirId ? [{ $match: { _id: { $ne: new mongoose.Types.ObjectId(excluirId) } } }] : []),
        { $unwind: "$pagos" },
        { $match: { "pagos.factura": { $in: ids } } },
        { $group: { _id: "$pagos.factura", total: { $sum: "$pagos.montoCobrado" } } },
      ]),
    ]);
    const facturaMap = Object.fromEntries(facturas.map((f) => [f._id.toString(), f]));
    const cobradoMap = Object.fromEntries(cobrados.map((r) => [r._id.toString(), r.total]));
    const enEsteCobro = {};
    for (const p of pagos) {
      const id = p.factura.toString();
      enEsteCobro[id] = (enEsteCobro[id] || 0) + Number(p.montoCobrado);
    }
    for (const [id, monto] of Object.entries(enEsteCobro)) {
      const f = facturaMap[id];
      if (!f) return "Una de las facturas del cobro no existe";
      const totalConIva = f.tipoFactura === "Factura X" ? f.total : f.total * 1.21;
      const saldo = totalConIva - (cobradoMap[id] || 0);
      if (monto > saldo + 0.01)
        return `A la factura N° ${f.numeroFactura} se le imputan ${pesos(monto)} pero su saldo es ${pesos(Math.max(0, saldo))}. Lo que sobra queda como saldo a favor del cliente.`;
    }
  }

  if (usado > 0) {
    const saldoFinal = await saldoAFavorCliente(cliente, { excluirId, incluir: cobro });
    if (saldoFinal < -0.01) {
      const disponible = await saldoAFavorCliente(cliente, { excluirId });
      return `El cliente tiene ${pesos(Math.max(0, disponible))} de saldo a favor; no alcanza para usar ${pesos(usado)}`;
    }
  }
  return null;
};

// Un cobro que dejó saldo a favor no se puede borrar/cambiar si ese saldo ya
// se usó en otro cobro: el cliente quedaría con saldo a favor negativo.
const validarSaldoRestante = async (cliente, excluirId, incluir = null) => {
  const saldo = await saldoAFavorCliente(cliente, { excluirId, incluir });
  if (saldo < -0.01)
    return `El saldo a favor que dejó este cobro ya se usó en otro cobro de ${cliente}. Primero modificá o borrá ese cobro.`;
  return null;
};

const recalcularEstadoFacturas = async (facturaIds) => {
  const ids = [...new Set(facturaIds.map((id) => id?.toString()).filter(Boolean))];
  if (!ids.length) return;

  const facturas = await Factura.find({ _id: { $in: ids } }, "_id tipoFactura total estadoPago").lean();

  // Un solo aggregate para todas las facturas a la vez
  const objectIds = ids.map((id) => new mongoose.Types.ObjectId(id));
  const resultados = await Cobro.aggregate([
    { $unwind: "$pagos" },
    { $match: { "pagos.factura": { $in: objectIds } } },
    { $group: { _id: "$pagos.factura", totalCobrado: { $sum: "$pagos.montoCobrado" } } },
  ]);
  const cobradoMap = Object.fromEntries(resultados.map((r) => [r._id.toString(), r.totalCobrado]));

  // Actualizar todas las facturas en una sola operación bulkWrite
  const bulkOps = facturas
    .filter((f) => f.estadoPago !== "Anulada")
    .map((f) => {
      const totalConIva = f.tipoFactura === "Factura X" ? f.total : f.total * 1.21;
      const totalCobrado = cobradoMap[f._id.toString()] || 0;
      const estadoPago = totalCobrado >= totalConIva - 0.01 ? "Pagada" : "Pendiente";
      return { updateOne: { filter: { _id: f._id }, update: { $set: { estadoPago } } } };
    });

  if (bulkOps.length > 0) await Factura.bulkWrite(bulkOps);
};

export const recalcularTodasLasFacturas = async (req, res) => {
  try {
    const facturas = await Factura.find({}, "_id tipoFactura total");
    await recalcularEstadoFacturas(facturas.map((f) => f._id));
    res.status(200).json({ msg: `${facturas.length} facturas recalculadas correctamente` });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al recalcular facturas" });
  }
};

export const obtenerCobros = async (req, res) => {
  try {
    // Las devoluciones de proveedores solo se piden desde Cheques (?incluirProveedores=true).
    const filtro = req.query.incluirProveedores === "true" ? {} : PROVEEDOR_FUERA;
    const cobros = await Cobro.find(filtro).sort({ createdAt: -1 }).lean();

    const facturaIds = [...new Set(
      cobros.flatMap((c) => (c.pagos || []).map((p) => p.factura?.toString()).filter(Boolean))
    )];
    const facturas = await Factura.find({ _id: { $in: facturaIds } })
      .select("tipoFactura total numeroFactura fecha remitos")
      .populate({ path: "remitos", select: "obra", populate: { path: "obra", select: "nombreobra" } })
      .lean();
    const facturaMap = Object.fromEntries(facturas.map((f) => [f._id.toString(), f]));

    const cobrosPopulados = cobros.map((c) => ({
      ...c,
      pagos: (c.pagos || []).map((p) => ({
        ...p,
        factura: facturaMap[p.factura?.toString()] ?? null,
      })),
    }));

    res.status(200).json(cobrosPopulados);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener cobros" });
  }
};

export const crearCobro = async (req, res) => {
  try {
    const { fecha, cliente, medioPago, mediosPago, pagos } = req.body;

    const error = await validarCobro({ cliente, mediosPago, pagos });
    if (error) return res.status(400).json({ msg: error });

    const numerosCheque = (mediosPago || [])
      .filter((m) => (m.medioPago === "Cheque" || m.medioPago === "E-Cheq") && m.numeroCheque)
      .map((m) => m.numeroCheque);

    if (numerosCheque.length > 0) {
      const duplicado = await Cobro.findOne({
        mediosPago: { $elemMatch: { medioPago: { $in: ["Cheque", "E-Cheq"] }, numeroCheque: { $in: numerosCheque } } },
      }).lean();
      if (duplicado) {
        const cheqDup = duplicado.mediosPago.find((m) => numerosCheque.includes(m.numeroCheque));
        return res.status(400).json({ msg: `El cheque N° ${cheqDup.numeroCheque} ya existe en otro cobro` });
      }
    }

    const nuevoCobro = new Cobro({ fecha, cliente, medioPago, mediosPago, pagos });
    await nuevoCobro.save();
    await recalcularEstadoFacturas((pagos || []).map((p) => p.factura));
    res.status(201).json({ msg: "Cobro registrado correctamente", cobro: nuevoCobro });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al crear cobro" });
  }
};

export const editarCobro = async (req, res) => {
  try {
    const cobroAnterior = await Cobro.findById(req.params.id);
    if (!cobroAnterior) return res.status(404).json({ msg: "Cobro no encontrado" });
    const idsAnteriores = (cobroAnterior.pagos || []).map((p) => p.factura);

    const error = await validarCobro(req.body, req.params.id);
    if (error) return res.status(400).json({ msg: error });
    // Si cambió el cliente, el anterior pierde el saldo a favor de este cobro.
    const errorSaldo =
      cobroAnterior.cliente !== req.body.cliente
        ? await validarSaldoRestante(cobroAnterior.cliente, req.params.id)
        : await validarSaldoRestante(req.body.cliente, req.params.id, req.body);
    if (errorSaldo) return res.status(400).json({ msg: errorSaldo });
    const cobroActualizado = await Cobro.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );
    const idsNuevos = ((req.body.pagos) || []).map((p) => p.factura);
    await recalcularEstadoFacturas([...idsAnteriores, ...idsNuevos]);
    res.status(200).json({ msg: "Cobro actualizado", cobro: cobroActualizado });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al editar cobro" });
  }
};

export const actualizarEstadoMedioPago = async (req, res) => {
  try {
    const { cobroId, medioIndex } = req.params;
    const { estado, observaciones, proveedor, tasaInteres, gastosPorc, montoDescontado, fechaCambio } = req.body;
    const updated = await Cobro.findByIdAndUpdate(
      cobroId,
      {
        $set: {
          [`mediosPago.${medioIndex}.estado`]: estado,
          [`mediosPago.${medioIndex}.proveedor`]: proveedor ?? "",
          [`mediosPago.${medioIndex}.tasaInteres`]: tasaInteres ?? null,
          [`mediosPago.${medioIndex}.gastosPorc`]: gastosPorc ?? null,
          [`mediosPago.${medioIndex}.montoDescontado`]: montoDescontado ?? null,
          [`mediosPago.${medioIndex}.fechaCambio`]: fechaCambio ?? "",
          [`mediosPago.${medioIndex}.observaciones`]: observaciones ?? "",
        },
      },
      { new: true }
    );
    if (!updated) return res.status(404).json({ msg: "Cobro no encontrado" });
    res.status(200).json({ msg: "Estado actualizado", cobro: updated });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al actualizar estado" });
  }
};

// Busca el cheque (Cheque o E-Cheq) en la posición indicada del cobro.
const buscarCheque = async (cobroId, medioIndex) => {
  if (!mongoose.isValidObjectId(cobroId)) return { error: [404, "Cobro no encontrado"] };
  const cobro = await Cobro.findById(cobroId);
  if (!cobro) return { error: [404, "Cobro no encontrado"] };
  const i = Number(medioIndex);
  const medio = cobro.mediosPago?.[i];
  if (!Number.isInteger(i) || !medio || !["Cheque", "E-Cheq"].includes(medio.medioPago))
    return { error: [404, "Cheque no encontrado"] };
  return { cobro, i };
};

// Si el cheque se borra, el cliente recibió menos: no puede quedar consumido
// un saldo a favor que ya no existe.
const validarCambioMonto = (cobro) =>
  cobro.origen === "proveedor"
    ? null
    : validarSaldoRestante(cobro.cliente, cobro._id, cobro.toObject());

// Borrar cheques es solo para Nacho (se reconoce por el nombre de usuario).
const esNacho = (usuario) =>
  String(usuario?.usuario || "")
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .includes("nacho");

export const borrarCheque = async (req, res) => {
  try {
    if (!esNacho(req.usuario))
      return res.status(403).json({ msg: "Solo Nacho puede borrar cheques." });
    const { cobro, i, error } = await buscarCheque(req.params.cobroId, req.params.medioIndex);
    if (error) return res.status(error[0]).json({ msg: error[1] });
    const estado = cobro.mediosPago[i].estado;
    if (estado && estado !== "En cartera")
      return res.status(400).json({ msg: `El cheque ya se utilizó (${estado}). Solo se pueden borrar cheques en cartera.` });
    if (cobro.mediosPago.length === 1)
      return res.status(400).json({ msg: "Es la única forma de pago del cobro. Para sacarlo, borrá el cobro completo." });
    cobro.mediosPago.splice(i, 1);

    // Si el cheque pagaba facturas, el cobro ya no alcanza para todo lo que
    // imputaba: se baja la imputación (de la última factura hacia atrás) y
    // esas facturas vuelven a quedar con saldo pendiente.
    const plano = cobro.toObject();
    const facturasAntes = (plano.pagos || []).map((p) => p.factura);
    let faltante = imputadoCobro(plano) - recibidoCobro(plano) - usadoSaldoAFavor(plano);
    const pagos = [...(plano.pagos || [])];
    for (let k = pagos.length - 1; k >= 0 && faltante > 0.01; k--) {
      const baja = Math.min(pagos[k].montoCobrado, faltante);
      pagos[k] = { ...pagos[k], montoCobrado: Math.round((pagos[k].montoCobrado - baja) * 100) / 100 };
      faltante -= baja;
    }
    cobro.pagos = pagos.filter((p) => p.montoCobrado > 0.01);

    const errorMonto = await validarCambioMonto(cobro);
    if (errorMonto) return res.status(400).json({ msg: errorMonto });
    const final = cobro.toObject();
    await Cobro.updateOne({ _id: cobro._id }, { $set: { mediosPago: final.mediosPago, pagos: final.pagos } });
    await recalcularEstadoFacturas(facturasAntes);
    res.status(200).json({ msg: "Cheque borrado", cobro });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al borrar el cheque" });
  }
};

export const eliminarCobro = async (req, res) => {
  try {
    const existente = await Cobro.findById(req.params.id, "cliente").lean();
    if (!existente) return res.status(404).json({ msg: "Cobro no encontrado" });
    const error = await validarSaldoRestante(existente.cliente, req.params.id);
    if (error) return res.status(400).json({ msg: error });
    const cobro = await Cobro.findByIdAndDelete(req.params.id);
    if (!cobro) return res.status(404).json({ msg: "Cobro no encontrado" });
    await recalcularEstadoFacturas((cobro.pagos || []).map((p) => p.factura));
    res.status(200).json({ msg: "Cobro eliminado correctamente" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al eliminar cobro" });
  }
};

export const obtenerChequesEnCartera = async (req, res) => {
  try {
    const cobros = await Cobro.find(
      {
        "mediosPago.medioPago": { $in: ["Cheque", "E-Cheq"] },
        "mediosPago.estado": { $in: ["En cartera", null, ""] }
      },
      { cliente: 1, mediosPago: 1, origen: 1 }
    ).lean();

    const filas = [];
    cobros.forEach((cobro) => {
      (cobro.mediosPago || []).forEach((m, medioIndex) => {
        if ((m.medioPago === "Cheque" || m.medioPago === "E-Cheq") &&
            (m.estado === "En cartera" || !m.estado)) {
          filas.push({
            _id: `${cobro._id}-${medioIndex}`,
            cobroId: cobro._id,
            medioIndex,
            cliente: cobro.origen === "proveedor" ? `${cobro.cliente} (proveedor)` : cobro.cliente,
            numeroCheque: m.numeroCheque || "",
            valor: m.monto,
            fechaVencimiento: m.fechaCobro || "",
            tipo: m.medioPago,
          });
        }
      });
    });

    res.status(200).json(filas);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener cheques en cartera" });
  }
};
