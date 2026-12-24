import { Router } from "express";
import {
  obtenerPagosProveedores,
  crearPagoProveedor,
  crearPagoEfectivoProveedor,
  imputarPagoProveedor,
  editarPagoProveedor,
  eliminarPagoProveedor,
  obtenerDevolucionesProveedores,
  crearDevolucionProveedor,
  eliminarDevolucionProveedor,
  crearAsignacionSaldo,
  eliminarAsignacionSaldo,
} from "../controllers/pagoProveedor.controller.js";

const router = Router();

router.get("/", obtenerPagosProveedores);
router.get("/devoluciones", obtenerDevolucionesProveedores);
router.post("/devoluciones", crearDevolucionProveedor);
router.delete("/devoluciones/:id", eliminarDevolucionProveedor);
router.post("/asignaciones", crearAsignacionSaldo);
router.delete("/asignaciones/:id", eliminarAsignacionSaldo);
router.post("/efectivo", crearPagoEfectivoProveedor);
router.post("/:id/imputar", imputarPagoProveedor);
router.post("/", crearPagoProveedor);
router.put("/:id", editarPagoProveedor);
router.delete("/:id", eliminarPagoProveedor);

export default router;
