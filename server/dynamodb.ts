import {
  CreateTableCommand,
  DescribeTableCommand,
  DynamoDBClient,
} from '@aws-sdk/client-dynamodb';
import {
  DeleteCommand,
  DynamoDBDocumentClient,
  GetCommand,
  PutCommand,
  QueryCommand,
  ScanCommand,
} from '@aws-sdk/lib-dynamodb';
import dotenv from 'dotenv';
import fs from 'fs';
import os from 'os';
import path from 'path';

// Ensure .env is loaded before inspecting process.env
dotenv.config();

export interface DynamoRecord<T = unknown> {
  PK: string;
  SK: string;
  entityType: string;
  data: T;
  updatedAt: string;
}

interface TableKeySchema {
  hashKey: string;
  rangeKey: string | null;
}

function resolveDataDir(): string {
  const preferred = path.resolve(process.cwd(), 'data');
  try {
    if (!fs.existsSync(preferred)) {
      fs.mkdirSync(preferred, {recursive: true});
    }
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    const fallback = path.join(os.tmpdir(), 'ihorse-dynamodb-data');
    if (!fs.existsSync(fallback)) {
      fs.mkdirSync(fallback, {recursive: true});
    }
    return fallback;
  }
}

const DATA_DIR = resolveDataDir();
const LOCAL_STORE_PATH = path.join(DATA_DIR, 'dynamodb-table.json');

export class DynamoRepository {
  private docClient: DynamoDBDocumentClient | null = null;
  private rawClient: DynamoDBClient | null = null;
  private tableName = 'moviepromo';
  private region = 'local';
  private endpoint = '';
  private mode: 'aws-dynamodb' | 'local-dynamodb-store' = 'local-dynamodb-store';
  private keySchema: TableKeySchema = {hashKey: 'PK', rangeKey: 'SK'};
  private connectionError: string | undefined;
  private localCache: Map<string, DynamoRecord> = new Map();
  private initialized = false;

  private cleanEnvVal(val: string | undefined): string {
    if (!val) return '';
    let s = val.trim();
    if (
      (s.startsWith('"') && s.endsWith('"')) ||
      (s.startsWith("'") && s.endsWith("'"))
    ) {
      s = s.slice(1, -1).trim();
    }
    if (/^MY_[A-Z0-9_]+$/i.test(s)) return '';
    return s;
  }

  private normalizeEndpoint(raw: string): string {
    if (!raw) return '';
    const candidate = /^https?:\/\//i.test(raw)
      ? raw
      : /^(localhost|127\.0\.0\.1)(:|\/|$)/i.test(raw)
        ? `http://${raw}`
        : `https://${raw}`;
    try {
      const parsed = new URL(candidate);
      return parsed.toString().replace(/\/$/, '');
    } catch {
      return '';
    }
  }

  private configureFromEnv() {
    dotenv.config();
    this.tableName =
      this.cleanEnvVal(process.env.DYNAMODB_TABLE_NAME) || 'moviepromo';
    this.region =
      this.cleanEnvVal(process.env.AWS_REGION) ||
      this.cleanEnvVal(process.env.APP_AWS_REGION) ||
      'local';
    const rawEndpoint = this.cleanEnvVal(process.env.DYNAMODB_ENDPOINT);
    this.endpoint = this.normalizeEndpoint(rawEndpoint);

    const accessKeyId =
      this.cleanEnvVal(process.env.AWS_ACCESS_KEY_ID) ||
      this.cleanEnvVal(process.env.APP_AWS_ACCESS_KEY_ID);
    const secretAccessKey =
      this.cleanEnvVal(process.env.AWS_SECRET_ACCESS_KEY) ||
      this.cleanEnvVal(process.env.APP_AWS_SECRET_ACCESS_KEY);
    const sessionToken =
      this.cleanEnvVal(process.env.AWS_SESSION_TOKEN) ||
      this.cleanEnvVal(process.env.APP_AWS_SESSION_TOKEN);
    const hasExplicitCreds = Boolean(accessKeyId && secretAccessKey);
    const isAwsComputeRuntime = Boolean(
      process.env.AWS_EXECUTION_ENV ||
        process.env.AWS_LAMBDA_FUNCTION_NAME ||
        process.env.AMPLIFY_COMPUTE ||
        process.env.USE_IAM_ROLE,
    );

    const hasAwsCreds = Boolean(
      this.region !== 'local' &&
        (hasExplicitCreds || this.endpoint || isAwsComputeRuntime),
    );

    if (hasAwsCreds) {
      this.mode = 'aws-dynamodb';
      this.rawClient = new DynamoDBClient({
        region: this.region,
        ...(this.endpoint ? {endpoint: this.endpoint} : {}),
        ...(hasExplicitCreds
          ? {
              credentials: {
                accessKeyId,
                secretAccessKey,
                ...(sessionToken ? {sessionToken} : {}),
              },
            }
          : this.endpoint
            ? {credentials: {accessKeyId: 'local', secretAccessKey: 'local'}}
            : {}),
      });
      this.docClient = DynamoDBDocumentClient.from(this.rawClient, {
        marshallOptions: {removeUndefinedValues: true},
      });
    } else {
      this.mode = 'local-dynamodb-store';
      this.rawClient = null;
      this.docClient = null;
    }
  }

  constructor() {
    this.configureFromEnv();
  }

  getStorageInfo() {
    return {
      mode: this.mode,
      tableName: this.tableName,
      region: this.region,
      endpoint:
        this.mode === 'aws-dynamodb'
          ? this.endpoint || `dynamodb.${this.region}.amazonaws.com`
          : 'data/dynamodb-table.json (Local DynamoDB Store)',
      keySchema: this.keySchema.rangeKey
        ? `${this.keySchema.hashKey} (HASH) + ${this.keySchema.rangeKey} (RANGE)`
        : `${this.keySchema.hashKey} (HASH)`,
      connectionError: this.connectionError,
    };
  }

  private compositeKey(PK: string, SK: string): string {
    return `${PK}::${SK}`;
  }

  private buildAwsKey(PK: string, SK: string): Record<string, string> {
    if (this.keySchema.rangeKey) {
      return {
        [this.keySchema.hashKey]: PK,
        [this.keySchema.rangeKey]: SK,
      };
    }
    return {
      [this.keySchema.hashKey]: this.compositeKey(PK, SK),
    };
  }

  private buildAwsItem<T>(record: DynamoRecord<T>): Record<string, unknown> {
    const keyAttrs = this.buildAwsKey(record.PK, record.SK);
    return {
      ...record,
      ...keyAttrs,
    };
  }

  private loadLocalStore() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    if (fs.existsSync(LOCAL_STORE_PATH)) {
      try {
        const raw = fs.readFileSync(LOCAL_STORE_PATH, 'utf-8');
        const parsed = JSON.parse(raw) as DynamoRecord[];
        this.localCache.clear();
        for (const item of parsed) {
          this.localCache.set(this.compositeKey(item.PK, item.SK), item);
        }
      } catch {
        this.localCache.clear();
      }
    }
  }

  private flushLocalStore() {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, {recursive: true});
    }
    const items = Array.from(this.localCache.values());
    const tmpPath = `${LOCAL_STORE_PATH}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(items, null, 2), 'utf-8');
    fs.renameSync(tmpPath, LOCAL_STORE_PATH);
  }

  private async waitForTableActive(): Promise<void> {
    if (!this.rawClient) return;
    for (let attempt = 0; attempt < 20; attempt++) {
      const desc = await this.rawClient.send(
        new DescribeTableCommand({TableName: this.tableName}),
      );
      if (desc.Table?.TableStatus === 'ACTIVE') {
        return;
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  }

  async init(forceReinit = false): Promise<void> {
    if (this.initialized && !forceReinit) return;

    this.configureFromEnv();
    this.connectionError = undefined;

    if (this.mode === 'aws-dynamodb' && this.rawClient) {
      try {
        const desc = await this.rawClient.send(
          new DescribeTableCommand({TableName: this.tableName}),
        );
        const schema = desc.Table?.KeySchema || [];
        const hash = schema.find((k) => k.KeyType === 'HASH')?.AttributeName;
        const range = schema.find((k) => k.KeyType === 'RANGE')?.AttributeName;
        this.keySchema = {
          hashKey: hash || 'PK',
          rangeKey: range || null,
        };
      } catch (err: unknown) {
        const name = (err as {name?: string})?.name;
        if (name === 'ResourceNotFoundException') {
          try {
            await this.rawClient.send(
              new CreateTableCommand({
                TableName: this.tableName,
                AttributeDefinitions: [
                  {AttributeName: 'PK', AttributeType: 'S'},
                  {AttributeName: 'SK', AttributeType: 'S'},
                ],
                KeySchema: [
                  {AttributeName: 'PK', KeyType: 'HASH'},
                  {AttributeName: 'SK', KeyType: 'RANGE'},
                ],
                BillingMode: 'PAY_PER_REQUEST',
              }),
            );
            await this.waitForTableActive();
            this.keySchema = {hashKey: 'PK', rangeKey: 'SK'};
          } catch (createErr: unknown) {
            this.connectionError =
              (createErr as Error)?.message ||
              'Failed to create DynamoDB table.';
            throw createErr;
          }
        } else {
          this.connectionError =
            (err as Error)?.message || 'Failed to connect to AWS DynamoDB.';
          throw err;
        }
      }
    } else {
      this.loadLocalStore();
    }

    this.initialized = true;
  }

  async put<T>(record: DynamoRecord<T>): Promise<void> {
    await this.init();
    if (this.mode === 'aws-dynamodb' && this.docClient) {
      await this.docClient.send(
        new PutCommand({
          TableName: this.tableName,
          Item: this.buildAwsItem(record),
        }),
      );
      return;
    }

    this.localCache.set(this.compositeKey(record.PK, record.SK), record);
    this.flushLocalStore();
  }

  async get<T>(PK: string, SK: string): Promise<DynamoRecord<T> | null> {
    await this.init();
    if (this.mode === 'aws-dynamodb' && this.docClient) {
      const res = await this.docClient.send(
        new GetCommand({
          TableName: this.tableName,
          Key: this.buildAwsKey(PK, SK),
        }),
      );
      return (res.Item as DynamoRecord<T> | undefined) ?? null;
    }

    return (
      (this.localCache.get(this.compositeKey(PK, SK)) as
        | DynamoRecord<T>
        | undefined) ?? null
    );
  }

  async queryByPK<T>(
    PK: string,
    skPrefix?: string,
  ): Promise<DynamoRecord<T>[]> {
    await this.init();
    if (this.mode === 'aws-dynamodb' && this.docClient) {
      if (this.keySchema.rangeKey) {
        const items: DynamoRecord<T>[] = [];
        let lastKey: Record<string, unknown> | undefined;
        do {
          const res = await this.docClient.send(
            new QueryCommand({
              TableName: this.tableName,
              KeyConditionExpression: skPrefix
                ? '#hk = :pk AND begins_with(#rk, :sk)'
                : '#hk = :pk',
              ExpressionAttributeNames: skPrefix
                ? {
                    '#hk': this.keySchema.hashKey,
                    '#rk': this.keySchema.rangeKey,
                  }
                : {'#hk': this.keySchema.hashKey},
              ExpressionAttributeValues: skPrefix
                ? {':pk': PK, ':sk': skPrefix}
                : {':pk': PK},
              ExclusiveStartKey: lastKey,
            }),
          );
          if (res.Items) {
            items.push(...(res.Items as DynamoRecord<T>[]));
          }
          lastKey = res.LastEvaluatedKey;
        } while (lastKey);
        return items;
      }

      // Single-key table fallback: scan filtering on stored PK/SK attributes
      const items: DynamoRecord<T>[] = [];
      let lastKey: Record<string, unknown> | undefined;
      do {
        const res = await this.docClient.send(
          new ScanCommand({
            TableName: this.tableName,
            FilterExpression: skPrefix
              ? '#pk = :pk AND begins_with(#sk, :sk)'
              : '#pk = :pk',
            ExpressionAttributeNames: skPrefix
              ? {'#pk': 'PK', '#sk': 'SK'}
              : {'#pk': 'PK'},
            ExpressionAttributeValues: skPrefix
              ? {':pk': PK, ':sk': skPrefix}
              : {':pk': PK},
            ExclusiveStartKey: lastKey,
          }),
        );
        if (res.Items) {
          items.push(...(res.Items as DynamoRecord<T>[]));
        }
        lastKey = res.LastEvaluatedKey;
      } while (lastKey);
      return items;
    }

    const out: DynamoRecord<T>[] = [];
    for (const item of this.localCache.values()) {
      if (item.PK === PK && (!skPrefix || item.SK.startsWith(skPrefix))) {
        out.push(item as DynamoRecord<T>);
      }
    }
    return out;
  }

  async scanByEntityType<T>(entityType: string): Promise<DynamoRecord<T>[]> {
    await this.init();
    if (this.mode === 'aws-dynamodb' && this.docClient) {
      const items: DynamoRecord<T>[] = [];
      let lastKey: Record<string, unknown> | undefined;
      do {
        const res = await this.docClient.send(
          new ScanCommand({
            TableName: this.tableName,
            FilterExpression: 'entityType = :et',
            ExpressionAttributeValues: {':et': entityType},
            ExclusiveStartKey: lastKey,
          }),
        );
        if (res.Items) {
          items.push(...(res.Items as DynamoRecord<T>[]));
        }
        lastKey = res.LastEvaluatedKey;
      } while (lastKey);
      return items;
    }

    const out: DynamoRecord<T>[] = [];
    for (const item of this.localCache.values()) {
      if (item.entityType === entityType) {
        out.push(item as DynamoRecord<T>);
      }
    }
    return out;
  }

  async scanAll(): Promise<DynamoRecord[]> {
    await this.init();
    if (this.mode === 'aws-dynamodb' && this.docClient) {
      const items: DynamoRecord[] = [];
      let lastKey: Record<string, unknown> | undefined;
      do {
        const res = await this.docClient.send(
          new ScanCommand({
            TableName: this.tableName,
            ExclusiveStartKey: lastKey,
          }),
        );
        if (res.Items) {
          items.push(...(res.Items as DynamoRecord[]));
        }
        lastKey = res.LastEvaluatedKey;
      } while (lastKey);
      return items;
    }

    return Array.from(this.localCache.values());
  }

  async delete(PK: string, SK: string): Promise<void> {
    await this.init();
    if (this.mode === 'aws-dynamodb' && this.docClient) {
      await this.docClient.send(
        new DeleteCommand({
          TableName: this.tableName,
          Key: this.buildAwsKey(PK, SK),
        }),
      );
      return;
    }

    this.localCache.delete(this.compositeKey(PK, SK));
    this.flushLocalStore();
  }
}

export const db = new DynamoRepository();
