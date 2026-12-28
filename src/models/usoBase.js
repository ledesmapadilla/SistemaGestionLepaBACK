import mongoose from "mongoose";

// Cuánto ocupaban las bases de Lepa cada día (28/12/2026), para el recuadro de
// uso de Pendientes: MongoDB no guarda ese historial. Un renglón por día, con
// la última medición. El _id es el día, "AAAA-MM-DD", así no necesita otro índice.
const usoBaseSchema = new mongoose.Schema(
  {
    _id: { type: String },
    usado: { type: Number, required: true }, // MB, datos más índices
  },
  { versionKey: false }
);

export default mongoose.model("UsoBase", usoBaseSchema);
