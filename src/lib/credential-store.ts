import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { randomUUID } from "node:crypto";
import { Pool } from "pg";
import type { Role, User } from "./types";

export type RegisteredCredential = User & { passwordHash: string };

const memoryCredentials = new Map<string, RegisteredCredential>();

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, passwordHash: string): boolean {
  const parts = passwordHash.split("$");
  if (parts.length !== 3 || parts[0] !== "scrypt") return false;
  const derived = scryptSync(password, parts[1], 64);
  const stored = Buffer.from(parts[2], "hex");
  return stored.length === derived.length && timingSafeEqual(stored, derived);
}

export interface CredentialStore {
  create(input: { name: string; email: string; password: string }): Promise<RegisteredCredential>;
  findByEmail(email: string): Promise<RegisteredCredential | null>;
  findById(id: string): Promise<RegisteredCredential | null>;
}

class MemoryCredentialStore implements CredentialStore {
  async create(input: { name: string; email: string; password: string }): Promise<RegisteredCredential> {
    const normalizedEmail = input.email.trim().toLowerCase();
    if ([...memoryCredentials.values()].some((item) => item.email?.toLowerCase() === normalizedEmail)) {
      throw new Error("EMAIL_EXISTS");
    }
    const credential: RegisteredCredential = {
      id: `user-${randomUUID()}`,
      role: "CREATOR",
      name: input.name.trim(),
      email: normalizedEmail,
      departmentId: "dept-operations",
      active: true,
      passwordHash: hashPassword(input.password),
    };
    memoryCredentials.set(credential.id, credential);
    return credential;
  }
  async findByEmail(email: string) {
    const normalizedEmail = email.trim().toLowerCase();
    return [...memoryCredentials.values()].find((item) => item.email?.toLowerCase() === normalizedEmail) ?? null;
  }
  async findById(id: string) {
    return memoryCredentials.get(id) ?? null;
  }
}

const poolGlobal = globalThis as typeof globalThis & { __requestFlowCredentialPool?: Pool; __requestFlowCredentialUrl?: string };

class PostgresCredentialStore implements CredentialStore {
  constructor(private readonly pool: Pool) {}
  async create(input: { name: string; email: string; password: string }): Promise<RegisteredCredential> {
    const normalizedEmail = input.email.trim().toLowerCase();
    const id = `user-${randomUUID()}`;
    try {
      await this.pool.query(
        `INSERT INTO requestflow_users (id, name, email, password_hash, role, department_id, active)
         VALUES ($1, $2, $3, $4, 'CREATOR', 'dept-operations', TRUE)`,
        [id, input.name.trim(), normalizedEmail, hashPassword(input.password)],
      );
    } catch (error) {
      if (error instanceof Error && "code" in error && error.code === "23505") throw new Error("EMAIL_EXISTS");
      throw error;
    }
    return { id, role: "CREATOR", name: input.name.trim(), email: normalizedEmail, departmentId: "dept-operations", active: true, passwordHash: "" };
  }
  async findByEmail(email: string): Promise<RegisteredCredential | null> {
    const result = await this.pool.query(
      `SELECT id, name, email, password_hash, role, department_id, active
       FROM requestflow_users WHERE lower(email) = $1 LIMIT 1`,
      [email.trim().toLowerCase()],
    );
    return rowToCredential(result.rows[0]);
  }
  async findById(id: string): Promise<RegisteredCredential | null> {
    const result = await this.pool.query(
      `SELECT id, name, email, password_hash, role, department_id, active
       FROM requestflow_users WHERE id = $1 LIMIT 1`,
      [id],
    );
    return rowToCredential(result.rows[0]);
  }
}

function rowToCredential(row: Record<string, unknown> | undefined): RegisteredCredential | null {
  if (!row) return null;
  return {
    id: String(row.id),
    name: String(row.name),
    email: String(row.email),
    role: String(row.role) as Role,
    departmentId: row.department_id ? String(row.department_id) : undefined,
    active: Boolean(row.active),
    passwordHash: String(row.password_hash),
  };
}

export function getCredentialStore(): CredentialStore {
  if (process.env.NODE_ENV !== "production") return new MemoryCredentialStore();
  const connectionString = process.env.DATABASE_URL;
  if (!connectionString) throw new Error("DATABASE_URL is required for account storage.");
  if (!poolGlobal.__requestFlowCredentialPool || poolGlobal.__requestFlowCredentialUrl !== connectionString) {
    poolGlobal.__requestFlowCredentialPool?.end().catch(() => undefined);
    poolGlobal.__requestFlowCredentialPool = new Pool({
      connectionString,
      max: 1,
      idleTimeoutMillis: 10_000,
      connectionTimeoutMillis: 5_000,
      query_timeout: 8_000,
    });
    poolGlobal.__requestFlowCredentialUrl = connectionString;
  }
  return new PostgresCredentialStore(poolGlobal.__requestFlowCredentialPool);
}
