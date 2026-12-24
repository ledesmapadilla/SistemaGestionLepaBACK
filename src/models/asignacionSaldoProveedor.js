import mongoose from "mongoose";

// Anotación de contra qué factura (ya pagada) fue la plata que le pagamos de más
// a un proveedor. Es informativa: no entra en el saldo de la cuenta corriente,
// ni en lo pagado de la factura, ni en los costos de la obra.
const asignacionSaldoProveedorSchema = new mongoose.Schema(
  {
    fecha: { type: String, required: true },
    proveedor: { type: String, required: true },
    factura: { type: mongoose.Schema.Types.ObjectId, ref: "FacturaProveedor", required: true },
    monto: { type: Number, required: true },
    observaciones: { type: String, default: "" },
  },
  { timestamps: true }
);

asignacionSaldoProveedorSchema.index({ factura: 1 });

export default mongoose.model("AsignacionSaldoProveedor", asignacionSaldoProveedorSchema);
