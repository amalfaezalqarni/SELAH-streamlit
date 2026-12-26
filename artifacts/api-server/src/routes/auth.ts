import { Router, type IRouter } from "express";
import {
  createFirstSupervisor,
  needsFirstSupervisor,
  requireUser,
  sessionToken,
  signIn,
  signOut,
  userToApi,
} from "../lib/auth";
import { UserFacingError } from "../lib/errors";

const router: IRouter = Router();

router.post("/auth/login", async (req, res) => {
  const { username, password } = (req.body ?? {}) as Record<string, unknown>;
  if (typeof username !== "string" || typeof password !== "string") {
    throw new UserFacingError("Enter a username and password.");
  }
  const address = req.ip ?? "unknown";
  res.json(userToApi(await signIn(username, password, address, res)));
});

router.get("/auth/setup", async (_req, res) => {
  res.json({ needed: await needsFirstSupervisor() });
});

router.post("/auth/setup", async (req, res) => {
  const { username, password, displayName } = (req.body ?? {}) as Record<
    string,
    unknown
  >;
  if (
    typeof username !== "string" ||
    typeof password !== "string" ||
    typeof displayName !== "string" ||
    !username.trim() ||
    !displayName.trim()
  ) {
    throw new UserFacingError("Enter a name, username and password.");
  }
  await createFirstSupervisor(username, displayName, password);
  const address = req.ip ?? "unknown";
  res.json(userToApi(await signIn(username, password, address, res)));
});

router.post("/auth/logout", async (req, res) => {
  await signOut(sessionToken(req), res);
  res.status(204).end();
});

router.get("/auth/me", requireUser, (req, res) => {
  res.json(userToApi(req.user!));
});

export default router;
