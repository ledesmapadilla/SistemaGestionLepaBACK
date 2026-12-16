import mongoose from "mongoose";

const personalSchema = new mongoose.Schema(
  {
    nombre: {
      type: String,
      required: true,
      unique: true,
    },
    semanal: [
      {
        valor: { type: Number, required: true },
        fecha: { type: String },
        cantJornales: { type: Number, default: 0 },
      },
    ],
    activo: { type: Boolean, default: true },
    empresa: { type: String, enum: ["Lepa", "TodoVial"], default: "Lepa" },
    fechaAlta: { type: String, default: null },
    fechaDesactivado: { type: String, default: null },
    // Días de vacaciones editados a mano, por año. Si un año no figura, la
    // página de Vacaciones calcula los que corresponden por antigüedad.
    vacaciones: [
      {
        anio: { type: Number, required: true },
        dias: { type: Number, required: true },
        _id: false,
      },
    ],
    // Por año (no se arrastra): ajuste a mano del saldo de vacaciones (lo que
    // se suma/resta al saldo calculado) y observaciones de la planilla.
    vacacionesAnio: [
      {
        anio: { type: Number, required: true },
        ajusteSaldo: { type: Number, default: 0 },
        observaciones: { type: String, default: "" },
        // Cada vez que se corrige el saldo a mano: cuándo, quién y de/a cuánto.
        historialSaldo: [
          {
            fecha: { type: String },
            usuario: { type: String, default: "" },
            anterior: { type: Number },
            nuevo: { type: Number },
            justificacion: { type: String, default: "" },
            _id: false,
          },
        ],
        _id: false,
      },
    ],
    // Página Cuentas personal: datos por año, cargados a mano desde Editar.
    // null = sin cargar (se muestra "-").
    cuentasAnio: [
      {
        anio: { type: Number, required: true },
        aguinaldoJunio: { type: Number, default: null },
        aguinaldoDiciembre: { type: Number, default: null },
        // Saldo que quedó del año anterior (puede ser negativo: debe el empleado).
        deudaAnterior: { type: Number, default: null },
        pagos: { type: Number, default: null },
        anticipos: { type: Number, default: null },
        // Anticipos cargados a mano desde el detalle de Anticipos ("Otro
        // anticipo"); se suman a los que vienen de Gastos Semanales.
        anticiposManuales: [
          {
            fecha: { type: String, default: "" }, // YYYY-MM-DD
            monto: { type: Number, required: true },
            detalle: { type: String, default: "" },
            _id: false,
          },
        ],
        // Pagos cargados uno por uno desde el detalle de Pagos ("Otro pago").
        // `pagos` (número suelto) queda como el total cargado antes de esto.
        pagosDetalle: [
          {
            fecha: { type: String, default: "" }, // YYYY-MM-DD
            monto: { type: Number, required: true },
            detalle: { type: String, default: "" },
            _id: false,
          },
        ],
        observaciones: { type: String, default: "" },
        _id: false,
      },
    ],
    talles: {
      camisa: { type: String, default: "" },
      pantalon: { type: String, default: "" },
      botines: { type: String, default: "" },
      otros: { type: String, default: "" }
    },
  },
  { timestamps: true }
);

export default mongoose.model("Personal", personalSchema);
