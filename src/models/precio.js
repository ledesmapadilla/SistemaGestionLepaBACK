import mongoose from "mongoose";

const precioSchema = new mongoose.Schema(
  {
    nombre: {
      type: String,
      required: true,
    },
    fecha: {
      type: Date,
      required: true,
    },
    maquina: {
      type: String,
      required: true,
    },
    completo: {
      type: Number,
      required: true,
    },
    sinGasoil: {
      type: Number,
      required: true,
    },
    porcentajeReal: {
      type: Number,
      required: true,
    },
    porcentajeTeorico: {
      type: Number,
      required: true,
    },
    // true = la guardó el sistema solo al cambiar un dato del cálculo
    // (helpers/listaPrecios.js); false = lista vieja creada a mano.
    automatica: { type: Boolean, default: false },
  },
  { timestamps: true }
);

// La lista vigente es la de fecha más reciente; el nombre agrupa sus 8 docs.
// El historial crece con cada cambio de variables / sueldos / consumos.
precioSchema.index({ fecha: -1 });
precioSchema.index({ nombre: 1 });

export default mongoose.model("Precio", precioSchema);
