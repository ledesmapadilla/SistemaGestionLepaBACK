import mongoose, { Schema } from "mongoose";

const aceiteSchema = new Schema(
  {
    tipo: { type: String, required: true },
    marca: { type: String, required: true, trim: true },
    denominacion: { type: String, trim: true },
    uso: { type: String, required: true, trim: true },

    // Alarma prendida a mano (grasa e hidráulico 68, ver ALARMA_MANUAL en el controller)
    alarmaManual: { type: Boolean, default: false },

    movimientos: [
      {
        tipoMov: { type: String, enum: ["INGRESO", "SALIDA"], required: true },
        fecha: { type: Date, required: true },
        proveedor: { type: String },
        marca: { type: String },
        litros: { type: Number, required: true },
        precio: { type: Number },
        maquina: { type: String },
        obra: { type: String },
        observaciones: { type: String, default: "" },
      }
    ],
  },
  { timestamps: true }
);

const Aceite = mongoose.model("Aceite", aceiteSchema);
export default Aceite;
