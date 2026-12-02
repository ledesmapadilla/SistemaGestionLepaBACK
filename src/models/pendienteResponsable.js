import mongoose from "mongoose";

const tareaSchema = new mongoose.Schema(
  {
    id: { type: String },
    fecha: { type: String, default: "" },
    maquina: { type: String, default: "" },
    // "tarea" es el Problema (mismas columnas que la tabla de Reparaciones).
    tarea: { type: String, default: "" },
    trabajoARealizar: { type: String, default: "" },
    trabajoRealizado: { type: String, default: "" },
    parte: { type: String, default: "" },
    dias: { type: String, default: "" },
    estado: { type: String, default: "Pendiente" },
    fechaTerminado: { type: String, default: "" },
    observaciones: { type: String, default: "" },
    // Vínculo con una reparación (para mantenerlas sincronizadas).
    reparacionId: { type: String, default: "" },
  },
  { _id: false }
);

const pendienteResponsableSchema = new mongoose.Schema(
  {
    responsable: { type: String, required: true, unique: true },
    tareas: { type: [tareaSchema], default: [] },
  },
  { timestamps: true }
);

export default mongoose.model("PendienteResponsable", pendienteResponsableSchema);
