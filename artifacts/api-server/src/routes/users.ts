import { Router, type IRouter } from "express";
import { asc, eq } from "drizzle-orm";
import { db, sessionsTable, usersTable, USER_ROLES } from "@workspace/db";
import { hashPassword, userToApi } from "../lib/auth";
import { UserFacingError } from "../lib/errors";
import { isUuid } from "../lib/ids";

const router: IRouter = Router();

router.get("/users", async (_req, res) => {
  const rows = await db
    .select()
    .from(usersTable)
    .orderBy(asc(usersTable.displayName));
  res.json(rows.map(userToApi));
});

router.post("/users", async (req, res) => {
  const body = (req.body ?? {}) as Record<string, unknown>;
  const username = String(body.username ?? "")
    .trim()
    .toLowerCase();
  const displayName = String(body.displayName ?? "").trim();
  const role = USER_ROLES.find((r) => r === body.role);
  if (!/^[\p{L}\p{N}._-]{3,40}$/u.test(username)) {
    throw new UserFacingError(
      "The username needs 3 to 40 letters, numbers, dots or dashes.",
    );
  }
  if (!displayName || displayName.length > 80 || !role) {
    throw new UserFacingError("Enter a name and choose a role.");
  }
  const [row] = await db
    .insert(usersTable)
    .values({
      username,
      displayName,
      role,
      passwordHash: await hashPassword(String(body.password ?? "")),
    })
    .onConflictDoNothing({ target: usersTable.username })
    .returning();
  if (!row) throw new UserFacingError("This username is already taken.", 409);
  res.status(201).json(userToApi(row));
});

router.patch("/users/:id", async (req, res) => {
  const id = String(req.params.id);
  const { active, password } = (req.body ?? {}) as Record<string, unknown>;
  if (id === req.user!.id && active === false) {
    throw new UserFacingError("You can't switch off your own account.");
  }
  const values: Partial<typeof usersTable.$inferInsert> = {};
  if (typeof active === "boolean") values.active = active;
  if (typeof password === "string") {
    values.passwordHash = await hashPassword(password);
  }
  if (!Object.keys(values).length)
    throw new UserFacingError("Nothing to change.");
  const [row] = isUuid(id)
    ? await db
        .update(usersTable)
        .set(values)
        .where(eq(usersTable.id, id))
        .returning()
    : [];
  if (!row) throw new UserFacingError("User not found.", 404);
  // A new password or a switched-off account ends every open session.
  if (values.passwordHash || values.active === false) {
    await db.delete(sessionsTable).where(eq(sessionsTable.userId, id));
  }
  res.json(userToApi(row));
});

export default router;
