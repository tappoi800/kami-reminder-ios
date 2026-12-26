import { describe, expect, it } from 'vitest';
import { D1ReminderRepository } from '../../worker/d1Repository';

type StubStatement = D1PreparedStatement & { sql: string };

class FakeD1 {
  readonly prepared: string[] = [];
  readonly runs: string[] = [];
  readonly batches: string[][] = [];

  constructor(private readonly firstResults: unknown[]) {}

  prepare(sql: string): D1PreparedStatement {
    this.prepared.push(sql);
    const statement = {
      sql,
      bind: () => statement,
      first: async <T>() => (this.firstResults.shift() ?? null) as T | null,
      run: async () => {
        this.runs.push(sql);
        return { success: true, meta: { changes: 1 }, results: [] };
      },
    } as unknown as StubStatement;
    return statement;
  }

  async batch(statements: D1PreparedStatement[]): Promise<D1Result[]> {
    this.batches.push(statements.map((statement) => (statement as StubStatement).sql));
    return statements.map(() => ({ success: true, meta: { changes: 1 }, results: [] })) as unknown as D1Result[];
  }
}

const identity = {
  subject: 'access-subject',
  email: 'user@example.com',
  displayName: 'User',
};

function repositoryWith(firstResults: unknown[]) {
  const db = new FakeD1(firstResults);
  const repository = new D1ReminderRepository(db as unknown as D1Database, null);
  return { db, repository };
}

describe('D1 user resolution hot path', () => {
  it('does not write when an existing identity is unchanged', async () => {
    const { db, repository } = repositoryWith([
      { user_id: 'user-1', email: 'user@example.com' },
      { id: 'user-1', email: 'user@example.com', display_name: 'User' },
    ]);

    await expect(repository.resolveUser(identity, '2026-08-09T00:00:00.000Z', () => 'new-user')).resolves.toBe('user-1');

    expect(db.runs).toEqual([]);
    expect(db.batches).toEqual([]);
    expect(db.prepared).toHaveLength(2);
  });

  it('updates only changed identity metadata without rerunning legacy adoption', async () => {
    const { db, repository } = repositoryWith([
      { user_id: 'user-1', email: 'user@example.com' },
      { id: 'user-1', email: 'user@example.com', display_name: 'Old Name' },
    ]);

    await expect(repository.resolveUser(identity, '2026-08-09T00:00:00.000Z', () => 'new-user')).resolves.toBe('user-1');

    expect(db.runs).toEqual([]);
    expect(db.batches).toHaveLength(1);
    expect(db.batches[0]).toHaveLength(1);
    expect(db.batches[0][0]).toContain('UPDATE users SET email');
    expect(db.prepared.join('\n')).not.toContain('INSERT OR IGNORE INTO app_state');
  });

  it('skips legacy migration writes when ownership was already established', async () => {
    const { db, repository } = repositoryWith([
      null,
      { id: 'user-1', email: 'user@example.com', display_name: 'User' },
      { user_id: 'user-1', email: 'user@example.com' },
      { value: 'user-1' },
    ]);

    await expect(repository.resolveUser(identity, '2026-08-09T00:00:00.000Z', () => 'new-user')).resolves.toBe('user-1');

    expect(db.runs).toHaveLength(1);
    expect(db.runs[0]).toContain('INSERT OR IGNORE INTO user_identities');
    expect(db.batches).toEqual([]);
  });
});
