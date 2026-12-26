/** Adds an account from the command line; the first supervisor needs this. */
import { createInterface } from "node:readline/promises";
import { parseArgs } from "node:util";
import {
  closeDb,
  db,
  usersTable,
  USER_ROLES,
  type UserRole,
} from "@workspace/db";
import { hashPassword } from "./lib/auth";

const { values } = parseArgs({
  // pnpm passes "--" on to the script.
  args: process.argv.slice(2).filter((arg) => arg !== "--"),
  options: {
    username: { type: "string" },
    name: { type: "string" },
    role: { type: "string", default: "supervisor" },
  },
});
const { username, name, role } = values;
if (!username || !name || !USER_ROLES.includes(role as UserRole)) {
  console.error(
    'Usage: create-user --username sara --name "Sara" [--role supervisor|employee]',
  );
  process.exit(1);
}

let password = process.env.SELAH_PASSWORD;
if (!password) {
  const prompt = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  password = await prompt.question("Password (at least 10 characters): ");
  prompt.close();
}

try {
  await db.insert(usersTable).values({
    username: username.trim().toLowerCase(),
    displayName: name,
    role: role as UserRole,
    passwordHash: await hashPassword(password),
  });
  console.log(`Created ${role} "${username}".`);
} catch (err) {
  const cause = err instanceof Error ? (err.cause ?? err) : err;
  console.error(cause instanceof Error ? cause.message : cause);
  process.exitCode = 1;
} finally {
  await closeDb();
}
