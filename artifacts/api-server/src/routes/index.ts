import { Router, type IRouter } from "express";
import { requireSupervisor, requireUser } from "../lib/auth";
import analyticsRouter from "./analytics";
import authRouter from "./auth";
import healthRouter from "./health";
import recordingsRouter from "./recordings";
import usersRouter from "./users";

const router: IRouter = Router();

router.use(healthRouter);
router.use(authRouter);
// Everything below needs a signed-in person.
router.use(requireUser);
router.use(recordingsRouter);
router.use(requireSupervisor);
router.use(usersRouter);
router.use(analyticsRouter);

export default router;
