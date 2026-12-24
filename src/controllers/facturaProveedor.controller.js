import FacturaProveedor from "../models/facturaProveedor.js";
import PagoProveedor from "../models/pagoProveedor.js";
import AsignacionSaldoProveedor from "../models/asignacionSaldoProveedor.js";
import { recalcularEstados } from "./pagoProveedor.controller.js";

export const obtenerFacturasProveedores = async (req, res) => {
  try {
    const { estadoPago } = req.query;
    let query = {};
    if (estadoPago) {
      query.estadoPago = estadoPago;
    }
    const facturas = await FacturaProveedor.find(query).sort({ createdAt: -1 });
    res.status(200).json(facturas);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener facturas de proveedores" });
  }
};

export const crearFacturaProveedor = async (req, res) => {
  try {
    const { fecha, tipoFactura, numeroFactura, proveedor, concepto, observaciones, obra, razonsocial, total } = req.body;
    const nueva = new FacturaProveedor({ fecha, tipoFactura, numeroFactura, proveedor, concepto, observaciones, obra, razonsocial, total });
    await nueva.save();
    res.status(201).json({ msg: "Factura creada correctamente", factura: nueva });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al crear factura de proveedor" });
  }
};

export const editarFacturaProveedor = async (req, res) => {
  try {
    const facturaActualizada = await FacturaProveedor.findByIdAndUpdate(
      req.params.id,
      req.body,
      { new: true, runValidators: true }
    );
    if (!facturaActualizada) {
      return res.status(404).json({ msg: "Factura no encontrada" });
    }
    // Cambiar el total o el tipo de factura mueve el saldo: una factura que ya
    // estaba saldada puede volver a quedar pendiente (y al reves), asi que se
    // revisa el estado contra lo que se le imputo hasta ahora.
    await recalcularEstados([facturaActualizada._id]);
    const facturaFinal = await FacturaProveedor.findById(req.params.id).lean();
    res.status(200).json({ msg: "Factura actualizada", factura: facturaFinal });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al editar factura de proveedor" });
  }
};

export const eliminarFacturaProveedor = async (req, res) => {
  try {
    const { id } = req.params;
    const factura = await FacturaProveedor.findById(id);
    if (!factura) {
      return res.status(404).json({ msg: "Factura no encontrada" });
    }

    // No permitir borrar una factura que tenga un pago asociado.
    const pagoAsociado = await PagoProveedor.findOne({ "pagos.factura": id }).lean();
    if (pagoAsociado) {
      return res.status(409).json({
        msg: "La factura tiene un pago asociado. Primero eliminá el pago en Pagos a Proveedores y luego podrás borrar la factura.",
      });
    }

    await FacturaProveedor.findByIdAndDelete(id);
    // El saldo que estaba anotado contra esta factura vuelve a quedar sin asignar.
    await AsignacionSaldoProveedor.deleteMany({ factura: id });
    res.status(200).json({ msg: "Factura eliminada correctamente" });
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al eliminar factura de proveedor" });
  }
};
