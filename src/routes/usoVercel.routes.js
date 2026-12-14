import { Router } from "express";
import { usoVercel } from "../controllers/usoVercel.controller.js";

const router = Router();

router.get("/", usoVercel);

export default router;
