import { PrismaPg } from "@prisma/adapter-pg";

export function createPostgresAdapter(connectionString: string) {
  const schema = new URL(connectionString).searchParams.get("schema") ?? undefined;
  return new PrismaPg({ connectionString }, { schema });
}
