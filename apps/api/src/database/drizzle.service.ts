import { Injectable, OnModuleDestroy } from "@nestjs/common";

import { createSqliteDb, resolveDatabasePath } from "./sqlite";

@Injectable()
export class DrizzleService implements OnModuleDestroy {
  private readonly sqlite: ReturnType<typeof createSqliteDb>["sqlite"];
  readonly db: ReturnType<typeof createSqliteDb>["db"];

  constructor() {
    const databasePath = resolveDatabasePath();
    const { sqlite, db } = createSqliteDb(databasePath);
    this.sqlite = sqlite;
    this.db = db;
  }

  async onModuleDestroy(): Promise<void> {
    this.sqlite.close();
  }
}
