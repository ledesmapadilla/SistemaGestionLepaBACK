import mongoose from "mongoose";

// Días de vacaciones por tramo de antigüedad, desde un año en adelante.
// Rige para un año la escala con el `anio` más alto que no lo supere; si no
// hay ninguna, la página usa la de ley (14 / 21 / 28 / 35).
// dias = [hasta 5 años, de 5 a 10, de 10 a 20, más de 20]
const escalaVacacionesSchema = new mongoose.Schema(
  {
    anio: { type: Number, required: true, unique: true },
    dias: {
      type: [Number],
      required: true,
      validate: {
        validator: (v) => Array.isArray(v) && v.length === 4 && v.every((n) => Number.isFinite(n) && n >= 0),
        message: "La escala debe tener 4 cantidades de días válidas",
      },
    },
  },
  { timestamps: true }
);

export default mongoose.model("EscalaVacaciones", escalaVacacionesSchema);
