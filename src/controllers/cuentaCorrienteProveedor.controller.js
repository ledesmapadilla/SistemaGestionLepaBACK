import FacturaProveedor from "../models/facturaProveedor.js";
import PagoProveedor from "../models/pagoProveedor.js";
import Cobro from "../models/cobro.js";
import { regexTexto } from "../helpers/textoFlexible.js";
import ChequePropio from "../models/chequePropio.js";
import AsignacionSaldoProveedor from "../models/asignacionSaldoProveedor.js";

const MEDIOS_CHEQUE = new Set(["Cheque propio", "E-Cheq propio", "Cheque tercero", "E-Cheq tercero"]);

const totalFactura = (f) =>
  f.tipoFactura === "Factura X" || f.tipoFactura === "Factura B" ? f.total : f.total * 1.21;

export const obtenerCuentaCorrienteProveedor = async (req, res) => {
  try {
    const { proveedor } = req.query;

    if (!proveedor) {
      // Optimización: Si no se especifica proveedor, devolvemos un resumen agregado para la pantalla principal.
      // Esto evita cargar miles de documentos y transferir gigabytes de datos innecesarios.
      const totalFacturaExpr = {
        $cond: [
          { $in: ["$tipoFactura", ["Factura X", "Factura B"]] },
          "$total",
          { $multiply: ["$total", 1.21] }
        ]
      };

      const [facturasAgg, pagosAgg, devolucionesAgg] = await Promise.all([
        FacturaProveedor.aggregate([
          {
            $group: {
              _id: "$proveedor",
              debito: {
                $sum: {
                  $cond: [
                    { $eq: ["$tipoFactura", "Nota de Crédito"] },
                    0,
                    totalFacturaExpr
                  ]
                }
              },
              credito: {
                $sum: {
                  $cond: [
                    { $eq: ["$tipoFactura", "Nota de Crédito"] },
                    { $abs: totalFacturaExpr },
                    0
                  ]
                }
              }
            }
          }
        ]),
        PagoProveedor.aggregate([
          {
            $project: {
              proveedor: 1,
              montoPago: { $sum: "$mediosPago.monto" }
            }
          },
          {
            $group: {
              _id: "$proveedor",
              credito: { $sum: "$montoPago" }
            }
          }
        ]),
        // Devoluciones del proveedor (se le pagó de más y nos devolvió): suben el saldo.
        Cobro.aggregate([
          { $match: { origen: "proveedor" } },
          { $group: { _id: "$cliente", debito: { $sum: { $sum: "$mediosPago.monto" } } } }
        ])
      ]);

      const resumen = {};
      facturasAgg.forEach((f) => {
        if (!f._id) return;
        resumen[f._id] = {
          proveedor: f._id,
          debito: f.debito || 0,
          credito: f.credito || 0,
        };
      });

      pagosAgg.forEach((p) => {
        if (!p._id) return;
        if (!resumen[p._id]) {
          resumen[p._id] = {
            proveedor: p._id,
            debito: 0,
            credito: 0,
          };
        }
        resumen[p._id].credito += p.credito || 0;
      });

      devolucionesAgg.forEach((d) => {
        if (!d._id) return;
        if (!resumen[d._id]) resumen[d._id] = { proveedor: d._id, debito: 0, credito: 0 };
        resumen[d._id].debito += d.debito || 0;
      });

      // Creamos la lista resumen simulando los movimientos individuales que espera el front
      const listaResumen = Object.values(resumen).map((r) => ({
        proveedor: r.proveedor,
        debito: r.debito,
        credito: r.credito,
        tipo: "Factura", // Dummy para complacer al mapeo del front
        fecha: "2000-01-01",
      }));

      return res.status(200).json(listaResumen);
    }

    // Detalle de un proveedor específico (Optimizado con índice por proveedor)
    const filtro = { proveedor: regexTexto(proveedor) };
    const [facturas, pagos, devoluciones] = await Promise.all([
      FacturaProveedor.find(filtro).sort({ fecha: 1 }).lean(),
      PagoProveedor.find(filtro).sort({ fecha: 1 }).populate({ path: "pagos.factura", select: "numeroFactura tipoFactura fecha obra concepto" }).lean(),
      Cobro.find({ cliente: regexTexto(proveedor), origen: "proveedor" }).sort({ fecha: 1 }).lean(),
    ]);

    // Pagos de más anotados contra facturas ya pagadas (informativo, no suma al saldo).
    const asignaciones = await AsignacionSaldoProveedor.find({ factura: { $in: facturas.map((f) => f._id) } })
      .sort({ createdAt: 1 })
      .lean();

    const movFacturas = facturas.map((f) => {
      const monto = totalFactura(f);
      const esNota = f.tipoFactura === "Nota de Crédito";
      return {
        _id: f._id,
        fecha: f.fecha,
        proveedor: f.proveedor,
        tipo: "Factura",
        numeroFactura: `${f.tipoFactura} - N° ${f.numeroFactura}`,
        descripcion: f.concepto || "-",
        obra: f.obra || "",
        esNota,
        estadoPago: f.estadoPago,
        asignaciones: asignaciones
          .filter((a) => a.factura.toString() === f._id.toString())
          .map(({ _id, fecha, monto, observaciones }) => ({ _id, fecha, monto, observaciones })),
        debito: esNota ? 0 : monto,
        credito: esNota ? Math.abs(monto) : 0,
      };
    });

    // Detalle de los cheques/e-cheqs usados en los pagos (2 consultas en total,
    // no una por cheque). Propios: colección ChequePropio. De terceros: el
    // cobro del cliente que lo entregó.
    const mediosCheque = pagos.flatMap((p) => (p.mediosPago || []).filter((m) => MEDIOS_CHEQUE.has(m.medioPago) && m.numeroCheque));
    const numPropios = [...new Set(mediosCheque.filter((m) => m.medioPago.endsWith("propio")).map((m) => m.numeroCheque))];
    const numTerceros = [...new Set(mediosCheque.filter((m) => m.medioPago.endsWith("tercero")).map((m) => m.numeroCheque))];
    const [chequesPropios, cobrosTerceros] = await Promise.all([
      numPropios.length ? ChequePropio.find({ numeroCheque: { $in: numPropios } }).lean() : [],
      numTerceros.length
        ? Cobro.find({ "mediosPago.numeroCheque": { $in: numTerceros } }, { cliente: 1, fecha: 1, mediosPago: 1 }).lean()
        : [],
    ]);
    const propioPorNumero = new Map(chequesPropios.map((c) => [c.numeroCheque, c]));
    const terceroPorClave = new Map();
    cobrosTerceros.forEach((c) =>
      (c.mediosPago || []).forEach((m) => {
        if (m.numeroCheque) terceroPorClave.set(`${m.medioPago}|${m.numeroCheque}`, { cobro: c, medio: m });
      })
    );
    const detalleCheque = (m) => {
      const base = {
        medioPago: m.medioPago,
        numeroCheque: m.numeroCheque,
        monto: m.monto || 0,
        fechaCobro: m.fechaCobro || "",
      };
      if (m.medioPago.endsWith("propio")) {
        const c = propioPorNumero.get(m.numeroCheque);
        return { ...base, fechaCobro: base.fechaCobro || c?.fechaCobro || "", estado: c?.estado || "" };
      }
      const tipo = m.medioPago === "Cheque tercero" ? "Cheque" : "E-Cheq";
      const t = terceroPorClave.get(`${tipo}|${m.numeroCheque}`);
      return {
        ...base,
        fechaCobro: base.fechaCobro || t?.medio.fechaCobro || "",
        estado: t?.medio.estado || "",
        recibidoDe: t?.cobro.cliente || "",
        fechaRecepcion: t?.cobro.fecha || "",
        observaciones: t?.medio.observaciones || "",
      };
    };

    const movPagos = pagos.map((p) => {
      const totalPagado = (p.mediosPago || []).reduce((sum, m) => sum + (m.monto || 0), 0);
      const medios = (p.mediosPago || []).map((m) => m.medioPago).join(", ") || "-";
      // Medios en orden, para que el front pueda hacer clic en los que son cheque.
      const mediosDetalle = (p.mediosPago || []).map((m) =>
        MEDIOS_CHEQUE.has(m.medioPago) && m.numeroCheque
          ? { ...detalleCheque(m), esCheque: true }
          : { medioPago: m.medioPago, monto: m.monto || 0, esCheque: false }
      );
      const numeros = [
        ...new Set((p.pagos || []).map((i) => i.factura?.numeroFactura).filter(Boolean)),
      ];
      return {
        _id: p._id,
        fecha: p.fecha,
        proveedor: p.proveedor,
        tipo: "Pago",
        numeroFactura: numeros.length > 0 ? numeros.join(", ") : "A cuenta corriente",
        descripcion: medios,
        mediosDetalle,
        // Para el detalle del pago: de dónde sale y a qué facturas se imputó.
        origen: (p.mediosPago || []).some((m) => m.medioPago === "Efectivo gastos semanal")
          ? "Gastos semanales"
          : "Pago a proveedores",
        observaciones: p.observaciones || "",
        imputaciones: (p.pagos || []).map((i) => ({
          numeroFactura: i.factura?.numeroFactura || "",
          tipoFactura: i.factura?.tipoFactura || "",
          fecha: i.factura?.fecha || "",
          obra: i.factura?.obra || "",
          concepto: i.factura?.concepto || "",
          montoPagado: i.montoPagado || 0,
        })),
        obra: "",
        debito: 0,
        credito: totalPagado,
      };
    });

    const movDevoluciones = devoluciones.map((d) => {
      const medios = (d.mediosPago || [])
        .map((m) => (m.numeroCheque ? `${m.medioPago} N° ${m.numeroCheque}` : m.medioPago))
        .join(", ");
      return {
        _id: d._id,
        fecha: d.fecha,
        proveedor: d.cliente,
        tipo: "Devolución",
        numeroFactura: "Devolución",
        descripcion: [medios, d.observaciones].filter(Boolean).join(" — ") || "-",
        obra: "",
        debito: (d.mediosPago || []).reduce((s, m) => s + (m.monto || 0), 0),
        credito: 0,
      };
    });

    const movimientos = [...movFacturas, ...movPagos, ...movDevoluciones].sort((a, b) => {
      const diff = new Date(a.fecha) - new Date(b.fecha);
      if (diff !== 0) return diff;
      return a.tipo === "Factura" ? -1 : 1;
    });

    res.status(200).json(movimientos);
  } catch (error) {
    console.error(error);
    res.status(500).json({ msg: "Error al obtener cuenta corriente de proveedores" });
  }
};
