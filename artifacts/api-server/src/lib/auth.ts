import {
  createHash,
  randomBytes,
  scrypt,
  timingSafeEqual,
  type ScryptOptions,
} from "node:crypto";
import type { RequestHandler, Response } from "express";
import { and, eq, gt, lt } from "drizzle-orm";
import {
  db,
  isEmbedded,
  sessionsTable,
  usersTable,
  type User,
} from "@workspace/db";
import { UserFacingError } from "./errors";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: User;
    }
  }
}

export const MIN_PASSWORD_LENGTH = 10;
const SESSION_MS = 12 * 60 * 60_000;
const COOKIE = "selah_session";
const COST: ScryptOptions = { N: 2 ** 16, r: 8, p: 1, maxmem: 2 ** 27 };

function derive(password: string, salt: Buffer) {
  return new Promise<Buffer>((resolve, reject) => {
    scrypt(password.normalize("NFKC"), salt, 32, COST, (err, key) =>
      err ? reject(err) : resolve(key),
    );
  });
}

export async function hashPassword(password: string) {
  if (password.length < MIN_PASSWORD_LENGTH) {
    throw new UserFacingError(
      `The password needs at least ${MIN_PASSWORD_LENGTH} characters.`,
    );
  }
  const salt = randomBytes(16);
  const key = await derive(password, salt);
  return `${salt.toString("base64")}:${key.toString("base64")}`;
}

async function passwordMatches(password: string, stored: string) {
  const [salt = "", key = ""] = stored.split(":");
  const wanted = Buffer.from(key, "base64");
  const given = await derive(password, Buffer.from(salt, "base64"));
  return wanted.length === given.length && timingSafeEqual(given, wanted);
}

const hashToken = (token: string) =>
  createHash("sha256").update(token).digest("hex");

// Slows down password guessing. Kept in memory: one server runs the app.
const WINDOW_MS = 15 * 60_000;
const failures = new Map<string, { count: number; until: number }>();

function checkLimit(key: string, limit: number) {
  const entry = failures.get(key);
  if (!entry || entry.until < Date.now()) return;
  if (entry.count >= limit) {
    throw new UserFacingError(
      "Too many attempts. Please wait 15 minutes and try again.",
      429,
    );
  }
}

function countFailure(key: string) {
  const now = Date.now();
  if (failures.size > 5_000) {
    for (const [k, v] of failures) if (v.until < now) failures.delete(k);
  }
  const entry = failures.get(key);
  if (entry && entry.until > now) entry.count += 1;
  else failures.set(key, { count: 1, until: now + WINDOW_MS });
}

// Compared when the user does not exist, so both cases take equally long.
const dummyHash = hashPassword(randomBytes(16).toString("hex"));

export async function signIn(
  username: string,
  password: string,
  address: string,
  res: Response,
): Promise<User> {
  const name = username.trim().toLowerCase();
  const keys = [
    { key: `user:${name}:${address}`, limit: 8 },
    { key: `address:${address}`, limit: 40 },
  ];
  for (const { key, limit } of keys) checkLimit(key, limit);
  const [user] = await db
    .select()
    .from(usersTable)
    .where(eq(usersTable.username, name));
  const matches = await passwordMatches(
    password,
    user?.passwordHash ?? (await dummyHash),
  );
  if (!user || !matches || !user.active) {
    for (const { key } of keys) countFailure(key);
    throw new UserFacingError("The username or password is wrong.", 401);
  }
  failures.delete(keys[0]!.key);

  const token = randomBytes(32).toString("base64url");
  await db.delete(sessionsTable).where(lt(sessionsTable.expiresAt, new Date()));
  await db.insert(sessionsTable).values({
    tokenHash: hashToken(token),
    userId: user.id,
    expiresAt: new Date(Date.now() + SESSION_MS),
  });
  res.cookie(COOKIE, token, {
    httpOnly: true,
    // Also keeps other websites from sending requests in the user's name.
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    maxAge: SESSION_MS,
    path: "/",
  });
  return user;
}

/**
 * Only the app on one's own computer, with its built-in database, creates the
 * first account in the browser. On a server that would let any visitor claim it.
 */
export async function needsFirstSupervisor() {
  if (!isEmbedded) return false;
  return (await db.$count(usersTable)) === 0;
}

let creating: Promise<void> = Promise.resolve();
export function createFirstSupervisor(
  username: string,
  displayName: string,
  password: string,
) {
  // One after the other, so two requests can't both be first.
  const result = creating.then(async () => {
    if (!(await needsFirstSupervisor())) {
      throw new UserFacingError("The first account already exists.", 409);
    }
    await db.insert(usersTable).values({
      username: username.trim().toLowerCase(),
      displayName: displayName.trim(),
      role: "supervisor",
      passwordHash: await hashPassword(password),
    });
  });
  creating = result.catch(() => {});
  return result;
}

export async function signOut(token: unknown, res: Response) {
  if (typeof token === "string") {
    await db
      .delete(sessionsTable)
      .where(eq(sessionsTable.tokenHash, hashToken(token)));
  }
  res.clearCookie(COOKIE, { path: "/" });
}

export const sessionToken = (req: Parameters<RequestHandler>[0]): unknown =>
  (req.cookies as Record<string, unknown> | undefined)?.[COOKIE];

export const requireUser: RequestHandler = async (req, _res, next) => {
  const token = sessionToken(req);
  const [row] =
    typeof token === "string"
      ? await db
          .select({ user: usersTable })
          .from(sessionsTable)
          .innerJoin(usersTable, eq(usersTable.id, sessionsTable.userId))
          .where(
            and(
              eq(sessionsTable.tokenHash, hashToken(token)),
              gt(sessionsTable.expiresAt, new Date()),
              eq(usersTable.active, true),
            ),
          )
      : [];
  if (!row) throw new UserFacingError("Please sign in.", 401);
  req.user = row.user;
  next();
};

export const requireSupervisor: RequestHandler = (req, _res, next) => {
  if (req.user?.role !== "supervisor") {
    throw new UserFacingError("Only supervisors can do this.", 403);
  }
  next();
};

export const userToApi = (user: User) => ({
  id: user.id,
  username: user.username,
  displayName: user.displayName,
  role: user.role,
  active: user.active,
});
