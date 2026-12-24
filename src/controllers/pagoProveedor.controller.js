import mongoose from "mongoose";
import PagoProveedor from "../models/pagoProveedor.js";
import FacturaProveedor from "../models/facturaProveedor.js";
import { regexTexto, mismoTexto } from "../helpers/textoFlexible.js";
import Cobro from "../models/cobro.js";
import ChequePropio from "../models/chequePropio.js";
import AsignacionSaldoProveedor from "../models/asignacionSaldoProveedor.js";
import { saldoProveedor, sumaMedios } from "../helpers/saldoProveedor.js";

const totalFactura = (f) =>
  f.tipoFactura === "Factura X" || f.tipoFactura === "Factura B" ? f.total : f.total * 1.21;

export const recalcularEstados = async (facturaIds) => {
  const ids = [...new Set(facturaIds.map((id) => id?.toString()).filter(Boolean))];
  if (ids.length === 0) return;

  const objectIds = ids.map((id) => new mongoose.Types.ObjectId(id));

  // Una sola consulta para traer las facturas y otra para sumar lo pagado por factura
  const [facturas, pagados] = await Promise.all([
    FacturaProveedor.find({ _id: { $in: objectIds } }),
    PagoProveedor.aggregate([
      { $match: { "pagos.factura": { $in: objectIds } } },
      { $unwind: "$pagos" },
      { $match: { "pagos.factura": { $in: objectIds } } },
      { $group: { _id: "$pagos.factura", total: { $sum: "$pagos.montoPagado" } } },
    ]),
  ]);

  const pagadoPorFactura = {};
  pagados.forEach((p) => { if (p._id) pagadoPorFactura[p._id.toString()] = p.total; });

  await Promise.all(
    facturas.map((factura) => {
      const totalPagado = pagadoPorFactura[factura._id.toString()] || 0;
      const estadoPago = totalPagado >= totalFactura(factura) - 0.01 ? "Pagada" : "Pendiente";
      return FacturaProveedor.updateOne({ _id: factura._id }, { estadoPago });
    })
  );
};

export const obtenerPagosProveedores = async (req, res) => {
  try {
    const { obra, proveedor } = req.query;
    let pagoQuery = {};
    if (obra) {
      const facturasConObra = await FacturaProveedor.find({ obra: regexTexto(obra) }, { _id: 1 }).lean();
      const ids = facturasConObra.map((f) => f._id);
      pagoQuery = { "pagos.factura": { $in: ids } };
    }
    if (proveedor) {
      pagoQuery.proveedor = regexTexto(proveedor);
    }
    const pagos = await PagoProveedor.find(pagoQuery).sort({ createdAt: -1 }).lean();
    const facturaIds = [...new Set(
      pagos.flatMap((p) => (p.pagos || []).map((i) => i.factura?.toString()).filter(Boolean))
    )];
    const facturas = await FacturaProveedor.find({ _id: { $in: facturaIds } }).lean();
    const facturaMap = {};
    facturas.forEach((f) => { facturaMap[f._id.toString()] = f; });
    const pagosPopulados = pagos.map((p) => ({
      ...p,
      pagos: (p.pagos || []).map((i) => ({
        ...i,
        factura: facturaMap[i.factura?.toString()] ?? null,
      })),
    }));
    res.status(200).json(pagosPopulados);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener pagos de proveedores" });
  }
};

export const crearPagoProveedor = async (req, res) => {
  try {
    const { fecha, proveedor, observaciones, mediosPago, pagos } = req.body;
    // Puede venir sin facturas (pago a cuenta corriente), pero no sin plata.
    if (sumaMedios({ mediosPago }) <= 0)
      return res.status(400).json({ msg: "Agregá al menos una forma de pago con monto" });
    const nuevoPago = new PagoProveedor({ fecha, proveedor, observaciones, mediosPago, pagos });
    await nuevoPago.save();
    await recalcularEstados((pagos || []).map((p) => p.factura));
    res.status(201).json({ msg: "Pago registrado correctamente", pago: nuevoPago });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al crear pago de proveedor" });
  }
};

// Usa lo que un pago dejó a cuenta corriente (medios − facturas imputadas) para
// pagar una factura pendiente. No mueve el saldo del proveedor: la plata ya estaba.
export const imputarPagoProveedor = async (req, res) => {
  try {
    const { factura: facturaId } = req.body;
    const monto = Math.round((Number(req.body.monto) || 0) * 100) / 100;
    if (!mongoose.isValidObjectId(facturaId) || monto <= 0)
      return res.status(400).json({ msg: "Factura y monto son obligatorios" });

    const [pago, factura] = await Promise.all([
      PagoProveedor.findById(req.params.id),
      FacturaProveedor.findById(facturaId).lean(),
    ]);
    if (!pago) return res.status(404).json({ msg: "Pago no encontrado" });
    if (!factura || !mismoTexto(factura.proveedor, pago.proveedor))
      return res.status(400).json({ msg: "La factura no es de este proveedor" });
    if (factura.tipoFactura === "Nota de Crédito")
      return res.status(400).json({ msg: "No se puede pagar una nota de crédito" });

    const disponible = sumaMedios(pago) - pago.pagos.reduce((s, i) => s + i.montoPagado, 0);
    if (monto > disponible + 0.01)
      return res.status(400).json({ msg: `El monto supera lo que quedó a cuenta corriente (${pesos(Math.max(0, disponible))})` });

    const pagosFactura = await PagoProveedor.find({ "pagos.factura": factura._id }, "pagos").lean();
    const pagado = pagosFactura
      .flatMap((p) => p.pagos)
      .filter((i) => i.factura.toString() === factura._id.toString())
      .reduce((s, i) => s + i.montoPagado, 0);
    const pendiente = totalFactura(factura) - pagado;
    if (monto > pendiente + 0.01)
      return res.status(400).json({ msg: `El monto supera el saldo de la factura (${pesos(Math.max(0, pendiente))})` });

    // Si el pago ya tenía parte imputada a esa factura, se suma a esa línea.
    const existente = pago.pagos.find((i) => i.factura.toString() === factura._id.toString());
    if (existente) existente.montoPagado = Math.round((existente.montoPagado + monto) * 100) / 100;
    else pago.pagos.push({ factura: factura._id, montoPagado: monto });
    await pago.save();
    await recalcularEstados([factura._id]);
    res.status(200).json({ msg: "Factura asignada al pago", pago });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al asignar la factura al pago" });
  }
};

export const crearPagoEfectivoProveedor = async (req, res) => {
  try {
    const { proveedor, monto, fecha } = req.body;
    const montoNum = Number(monto) || 0;
    if (!proveedor || montoNum <= 0) {
      return res.status(400).json({ msg: "Proveedor y monto válido son requeridos" });
    }

    // Consultas en paralelo para agilizar la respuesta
    const [facturas, pagosPrevios] = await Promise.all([
      FacturaProveedor.find({
        proveedor,
        tipoFactura: { $ne: "Nota de Crédito" },
      }).sort({ fecha: 1 }),
      PagoProveedor.aggregate([
        { $match: { proveedor } },
        { $unwind: "$pagos" },
        { $group: { _id: "$pagos.factura", total: { $sum: "$pagos.montoPagado" } } },
      ]),
    ]);
    const pagadoPorFactura = {};
    pagosPrevios.forEach((p) => { if (p._id) pagadoPorFactura[p._id.toString()] = p.total; });

    // Facturas con saldo pendiente (más viejas primero)
    const facturasPend = facturas
      .map((f) => ({ id: f._id, pendiente: totalFactura(f) - (pagadoPorFactura[f._id.toString()] || 0) }))
      .filter((x) => x.pendiente > 0.01);

    if (facturasPend.length === 0) {
      return res.status(400).json({ msg: "El proveedor no tiene deuda pendiente para imputar el pago" });
    }

    // Imputación FIFO con redondeo de hasta $1: si lo que queda de una factura
    // es menor o igual a $1, se salda completa (no quedan saldos de centavos).
    let restante = montoNum;
    const asignaciones = [];
    for (const x of facturasPend) {
      if (restante <= 0.01) break;
      let aplicar = Math.min(restante, x.pendiente);
      if (x.pendiente - aplicar <= 1) aplicar = x.pendiente;
      asignaciones.push({ factura: x.id, montoPagado: aplicar });
      restante -= aplicar;
    }
    // Excedente real (> $1) se imputa a la última factura; un sobrante menor
    // (diferencia de centavos por el redondeo del monto) se descarta.
    if (restante > 1) {
      asignaciones[asignaciones.length - 1].montoPagado += restante;
    }

    const totalImputado = asignaciones.reduce((s, a) => s + a.montoPagado, 0);

    const nuevoPago = new PagoProveedor({
      fecha: fecha || new Date().toLocaleDateString("en-CA"),
      proveedor,
      mediosPago: [{ medioPago: "Efectivo gastos semanal", monto: totalImputado }],
      pagos: asignaciones,
    });
    await nuevoPago.save();
    await recalcularEstados(asignaciones.map((a) => a.factura));
    res.status(201).json({ msg: "Pago en efectivo registrado", pago: nuevoPago });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al registrar pago en efectivo", detalle: error.message });
  }
};

export const editarPagoProveedor = async (req, res) => {
  try {
    const pagoAnterior = await PagoProveedor.findById(req.params.id);
    if (!pagoAnterior) return res.status(404).json({ msg: "Pago no encontrado" });
    const idsAnteriores = (pagoAnterior.pagos || []).map((p) => p.factura);
    const pagoActualizado = await PagoProveedor.findByIdAndUpdate(
      req.params.id, req.body, { new: true, runValidators: true }
    );
    const idsNuevos = ((req.body.pagos) || []).map((p) => p.factura);
    await recalcularEstados([...idsAnteriores, ...idsNuevos]);
    res.status(200).json({ msg: "Pago actualizado", pago: pagoActualizado });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al editar pago de proveedor" });
  }
};

export const eliminarPagoProveedor = async (req, res) => {
  try {
    const { id } = req.params;
    const pago = await PagoProveedor.findById(id);
    if (!pago) return res.status(404).json({ msg: "Pago no encontrado" });

    // Procesar los medios de pago para restaurar cheques
    if (pago.mediosPago && pago.mediosPago.length > 0) {
      for (const m of pago.mediosPago) {
        if (m.medioPago === "Cheque tercero" || m.medioPago === "E-Cheq tercero") {
          const tipoCheque = m.medioPago === "Cheque tercero" ? "Cheque" : "E-Cheq";
          // Buscar el cobro que contiene este cheque con el estado "Pago proveedores"
          const cobro = await Cobro.findOne({
            "mediosPago": {
              $elemMatch: {
                medioPago: tipoCheque,
                numeroCheque: m.numeroCheque,
                estado: "Pago proveedores"
              }
            }
          });

          if (cobro) {
            const index = cobro.mediosPago.findIndex(
              (c) => c.medioPago === tipoCheque && c.numeroCheque === m.numeroCheque && c.estado === "Pago proveedores"
            );
            if (index !== -1) {
              await Cobro.updateOne(
                { _id: cobro._id },
                {
                  $set: {
                    [`mediosPago.${index}.estado`]: "En cartera",
                    [`mediosPago.${index}.proveedor`]: ""
                  }
                }
              );
            }
          }
        } else if (m.medioPago === "Cheque propio" || m.medioPago === "E-Cheq propio") {
          // Eliminar el cheque propio emitido para este pago
          await ChequePropio.deleteOne({ numeroCheque: m.numeroCheque });
        }
      }
    }

    await PagoProveedor.findByIdAndDelete(id);
    await recalcularEstados((pago.pagos || []).map((p) => p.factura));
    res.status(200).json({ msg: "Pago eliminado correctamente" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al eliminar pago de proveedor" });
  }
};

// ── Asignación del saldo negativo a facturas ya pagadas ─────────────
// Solo deja anotado contra qué factura fue el pago de más: no mueve el saldo.
// Se leen junto con el detalle de la cuenta corriente del proveedor.
export const crearAsignacionSaldo = async (req, res) => {
  try {
    const { proveedor, factura: facturaId, observaciones = "" } = req.body;
    const monto = Math.round((Number(req.body.monto) || 0) * 100) / 100;
    if (!proveedor || !mongoose.isValidObjectId(facturaId) || monto <= 0)
      return res.status(400).json({ msg: "Proveedor, factura y monto son obligatorios" });

    const facturas = await FacturaProveedor.find(
      { proveedor: regexTexto(proveedor) }, "estadoPago tipoFactura"
    ).lean();
    const factura = facturas.find((f) => f._id.toString() === facturaId.toString());
    if (!factura) return res.status(404).json({ msg: "La factura no es de este proveedor" });
    if (factura.tipoFactura === "Nota de Crédito" || factura.estadoPago !== "Pagada")
      return res.status(400).json({ msg: "Solo se puede asignar a una factura ya pagada" });

    const [saldo, previas] = await Promise.all([
      saldoProveedor(proveedor),
      AsignacionSaldoProveedor.find({ factura: { $in: facturas.map((f) => f._id) } }, "monto").lean(),
    ]);
    const disponible = -saldo - previas.reduce((s, a) => s + a.monto, 0);
    if (monto > disponible + 0.01)
      return res.status(400).json({ msg: `El monto supera lo que queda sin asignar (${pesos(Math.max(0, disponible))})` });

    const asignacion = await AsignacionSaldoProveedor.create({
      fecha: new Date().toLocaleDateString("en-CA", { timeZone: "America/Argentina/Buenos_Aires" }),
      proveedor,
      factura: factura._id,
      monto,
      observaciones,
    });
    res.status(201).json({ msg: "Saldo asignado", asignacion });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al asignar el saldo" });
  }
};

export const eliminarAsignacionSaldo = async (req, res) => {
  try {
    const borrada = await AsignacionSaldoProveedor.findByIdAndDelete(req.params.id);
    if (!borrada) return res.status(404).json({ msg: "Asignación no encontrada" });
    res.status(200).json({ msg: "Asignación eliminada" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al eliminar la asignación" });
  }
};

// ── Devoluciones de proveedores ─────────────────────────────────────
// Cuando a un proveedor se le pagó de más (saldo negativo) y nos devuelve la
// plata. Se guarda como Cobro con origen "proveedor" para que los cheques
// entren en cartera (Contable → Cheques) y se puedan usar como cualquier otro.
const MEDIOS_DEVOLUCION = ["Cheque", "E-Cheq", "Efectivo", "Transferencia"];
const pesos = (n) => Number(n).toLocaleString("es-AR", { style: "currency", currency: "ARS" });

export const obtenerDevolucionesProveedores = async (req, res) => {
  try {
    const filtro = { origen: "proveedor" };
    if (req.query.proveedor) filtro.cliente = regexTexto(req.query.proveedor);
    const devoluciones = await Cobro.find(filtro, "fecha cliente mediosPago observaciones createdAt")
      .sort({ fecha: -1 })
      .lean();
    res.status(200).json(devoluciones.map((d) => ({ ...d, proveedor: d.cliente })));
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener devoluciones de proveedores" });
  }
};

export const crearDevolucionProveedor = async (req, res) => {
  try {
    const { fecha, proveedor, observaciones = "", mediosPago = [] } = req.body;
    if (!fecha || !proveedor) return res.status(400).json({ msg: "Fecha y proveedor son obligatorios" });
    if (!mediosPago.length) return res.status(400).json({ msg: "Agregá al menos una forma de cobro" });
    for (const m of mediosPago) {
      if (!MEDIOS_DEVOLUCION.includes(m.medioPago) || !(Number(m.monto) > 0))
        return res.status(400).json({ msg: "Cada forma de cobro necesita tipo y monto mayor a 0" });
      if ((m.medioPago === "Cheque" || m.medioPago === "E-Cheq") && (!m.numeroCheque?.trim() || !m.fechaCobro))
        return res.status(400).json({ msg: "Cada cheque necesita número y fecha de vencimiento" });
    }

    const saldo = await saldoProveedor(proveedor);
    const total = sumaMedios({ mediosPago });
    if (saldo > -0.01)
      return res.status(400).json({ msg: `${proveedor} no tiene saldo a nuestro favor` });
    if (total > -saldo + 0.01)
      return res.status(400).json({ msg: `La devolución (${pesos(total)}) supera lo que nos debe ${proveedor} (${pesos(-saldo)})` });

    const numeros = mediosPago
      .filter((m) => m.medioPago === "Cheque" || m.medioPago === "E-Cheq")
      .map((m) => m.numeroCheque.trim());
    if (numeros.length) {
      const dup = await Cobro.findOne({
        mediosPago: { $elemMatch: { medioPago: { $in: ["Cheque", "E-Cheq"] }, numeroCheque: { $in: numeros } } },
      }).lean();
      if (dup) {
        const n = dup.mediosPago.find((m) => numeros.includes(m.numeroCheque))?.numeroCheque;
        return res.status(400).json({ msg: `El cheque N° ${n} ya está cargado` });
      }
    }

    const devolucion = await Cobro.create({
      fecha,
      cliente: proveedor,
      origen: "proveedor",
      observaciones,
      mediosPago: mediosPago.map((m) => ({
        medioPago: m.medioPago,
        monto: Number(m.monto),
        numeroCheque: (m.numeroCheque || "").trim(),
        fechaCobro: m.fechaCobro || "",
      })),
      pagos: [],
    });
    res.status(201).json({ msg: "Devolución registrada", devolucion });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al registrar la devolución" });
  }
};

export const eliminarDevolucionProveedor = async (req, res) => {
  try {
    const devolucion = await Cobro.findOne({ _id: req.params.id, origen: "proveedor" });
    if (!devolucion) return res.status(404).json({ msg: "Devolución no encontrada" });
    // Si un cheque ya se usó (pago a proveedor, depósito, cambio) no se puede borrar.
    const usado = devolucion.mediosPago.find(
      (m) => (m.medioPago === "Cheque" || m.medioPago === "E-Cheq") && m.estado && m.estado !== "En cartera"
    );
    if (usado)
      return res.status(400).json({ msg: `El cheque N° ${usado.numeroCheque} ya no está en cartera (${usado.estado}). Primero revertilo en Cheques.` });
    await Cobro.deleteOne({ _id: devolucion._id });
    res.status(200).json({ msg: "Devolución eliminada" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al eliminar la devolución" });
  }
};
