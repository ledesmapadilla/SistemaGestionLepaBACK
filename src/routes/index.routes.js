import { Router } from "express";
import clientesRoutes from "./cliente.routes.js";
import proveedoresRoutes from "./proveedor.routes.js";
import obrasRoutes from "./obra.routes.js";
import remitosRoutes from "./remito.routes.js";
import personalRoutes from "./personal.routes.js";
import maquinaRoutes from "./maquina.routes.js";
import gastosRoutes from "./gasto.routes.js";
import aceitesRoutes from "./aceite.routes.js";
import usuariosRoutes from "./usuario.routes.js";
import variablesRoutes from "./variable.routes.js";
import preciosRoutes from "./precio.routes.js";
import consumoGasoilRoutes from "./consumoGasoil.routes.js";
import facturasRoutes from "./factura.routes.js";
import cobrosRoutes from "./cobro.routes.js";
import cuentaCorrienteRoutes from "./cuentaCorriente.routes.js";
import asistenciaRoutes from "./asistencia.routes.js";
import gastoSemanalRoutes from "./gastoSemanal.routes.js";
import serviceMaquinaRoutes from "./serviceMaquina.routes.js";
import reparacionMaquinaRoutes from "./reparacionMaquina.routes.js";
import tableroRoutes from "./tablero.routes.js";
import facturasProveedoresRoutes from "./facturaProveedor.routes.js";
import pagosProveedoresRoutes from "./pagoProveedor.routes.js";
import cuentaCorrienteProveedorRoutes from "./cuentaCorrienteProveedor.routes.js";
import bateriasRoutes from "./bateria.routes.js";
import registroBateriaRoutes from "./registroBateria.routes.js";
import cubiertasRoutes from "./cubierta.routes.js";
import registroCubiertaRoutes from "./registroCubierta.routes.js";
import chequesPropioRoutes from "./chequePropio.routes.js";
import dato931Routes from "./dato931.routes.js";
import datoImpuestoRoutes from "./datoImpuesto.routes.js";
import pendienteResponsableRoutes from "./pendienteResponsable.routes.js";
import pendienteReunionRoutes from "./pendienteReunion.routes.js";
import tareaSemanaRoutes from "./tareaSemana.routes.js";
import entregaEPPRoutes from "./entregaEPP.routes.js";
import cargaGasoilRoutes from "./cargaGasoil.routes.js";
import filtroMaquinaRoutes from "./filtroMaquina.routes.js";
import publicoGasoilRoutes from "./publicoGasoil.routes.js";
import usuariosPublicoRoutes from "./usuarioPublico.routes.js";
import escalaVacacionesRoutes from "./escalaVacaciones.routes.js";
import usoVercelRoutes from "./usoVercel.routes.js";
import verificarToken from "../middleware/auth.middleware.js";

const router = Router();

// Rutas públicas (sin token)
// Solo login y verificar-acceso: el ABM de usuarios va más abajo, protegido.
router.use("/usuarios", usuariosPublicoRoutes);
// Alta de gasoil desde el celular, que no loguea. Solo opciones + POST.
router.use("/publico/gasoil", publicoGasoilRoutes);

// Middleware de autenticación para todo lo demás
router.use(verificarToken);

// Rutas protegidas
router.use("/usuarios", usuariosRoutes);
router.use("/clientes", clientesRoutes);
router.use("/proveedores", proveedoresRoutes);
router.use("/obras", obrasRoutes);
router.use("/remitos", remitosRoutes);
router.use("/personal", personalRoutes);
router.use("/maquina", maquinaRoutes);
router.use("/gastos", gastosRoutes);
router.use("/aceites", aceitesRoutes);
router.use("/variables", variablesRoutes);
router.use("/precios", preciosRoutes);
router.use("/consumo-gasoil", consumoGasoilRoutes);
router.use("/facturas", facturasRoutes);
router.use("/cobros", cobrosRoutes);
router.use("/cuenta-corriente", cuentaCorrienteRoutes);
router.use("/asistencia", asistenciaRoutes);
router.use("/gasto-semanal", gastoSemanalRoutes);
router.use("/service-maquina", serviceMaquinaRoutes);
router.use("/reparaciones-maquina", reparacionMaquinaRoutes);
router.use("/tablero", tableroRoutes);
router.use("/facturas-proveedores", facturasProveedoresRoutes);
router.use("/pagos-proveedores", pagosProveedoresRoutes);
router.use("/cuenta-corriente-proveedores", cuentaCorrienteProveedorRoutes);
router.use("/baterias", bateriasRoutes);
router.use("/registro-baterias", registroBateriaRoutes);
router.use("/cubiertas", cubiertasRoutes);
router.use("/registro-cubiertas", registroCubiertaRoutes);
router.use("/cheques-propio", chequesPropioRoutes);
router.use("/dato931", dato931Routes);
router.use("/dato-impuesto", datoImpuestoRoutes);
router.use("/pendientes-responsable", pendienteResponsableRoutes);
router.use("/pendientes-reunion", pendienteReunionRoutes);
router.use("/tareas-semana", tareaSemanaRoutes);
router.use("/entrega-epp", entregaEPPRoutes);
router.use("/cargas-gasoil", cargaGasoilRoutes);
router.use("/filtros-maquina", filtroMaquinaRoutes);
router.use("/escala-vacaciones", escalaVacacionesRoutes);
router.use("/uso-vercel", usoVercelRoutes);

export default router;
