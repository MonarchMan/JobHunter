import { createHash, randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, readdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import type { AppConfig } from './config.js';
import { gatewayPricingModels } from './gateway-pricing.js';
import { legacyPricingModels } from './legacy-domestic-pricing.js';
import { preferredModelCurrency, resolveModelPricing } from './model-pricing.js';
import { domesticPricingModels, isDomesticModelApi } from './pricing-catalog.js';

/** 单价以原币种每百万 Token 计；未提交的项继续由既有配置和目录决定。 */
const amount = z
  .number()
  .nonnegative()
  .max(Number.MAX_SAFE_INTEGER / 1_000_000)
  .optional();
const ratesSchema = z
  .object({
    inputPrice: amount,
    outputPrice: amount,
    cacheReadPrice: amount,
    cacheWritePrice: amount,
    cacheWrite1hPrice: amount,
  })
  .strict();
const provider = z
  .string()
  .trim()
  .toLowerCase()
  .max(255)
  .refine((value) => {
    try {
      return new URL('https://' + value).host === value && !/[/?#@]/u.test(value);
    } catch {
      return false;
    }
  });
export const priceSettingSchema = z
  .object({
    provider,
    model: z
      .string()
      .trim()
      .min(1)
      .max(200)
      .regex(/^[^\s\p{C}]+$/u),
    currency: z.enum(['USD', 'CNY']),
    rates: ratesSchema,
  })
  .strict();
const priceKeySchema = priceSettingSchema.omit({ rates: true });
const deletedPriceSchema = priceKeySchema.extend({ deleted: z.literal(true) });
const storedPriceSchema = z.union([priceSettingSchema, deletedPriceSchema]);
export type PriceSetting = z.infer<typeof priceSettingSchema>;
/** 每次请求固定的有效覆盖；删除条目时阻止目录和环境配置重新给它报价。 */
export type RequestPriceOverrides = PriceSetting['rates'] & { pricingDeleted?: true };
type PriceKey = Omit<PriceSetting, 'rates'>;
export interface ManagedPrice extends PriceSetting {
  defaults: readonly (number | null)[];
}
/** 完整模型名保留路由前缀且比较时忽略大小写；同名网关和不同币种各自覆盖。 */
function identity(key: PriceKey): string {
  return JSON.stringify([key.provider, key.model.toLowerCase(), key.currency]);
}
/** 旧版本按原始模型名散列；读取时回退可避免已有自定义报价在升级后失效。 */
function legacyIdentity(key: PriceKey): string {
  return JSON.stringify([key.provider, key.model, key.currency]);
}
function missing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT';
}
/** 每个报价独立原子替换，CLI、Web 和工作线程均可在下一次 HTTP 请求读取。 */
export class ModelPriceSettings {
  private readonly directory: string;
  public constructor(dataRoot: string) {
    this.directory = join(dataRoot, 'model-pricing');
  }
  private file(key: PriceKey): string {
    return join(this.directory, createHash('sha256').update(identity(key)).digest('hex') + '.json');
  }
  private legacyFile(key: PriceKey): string {
    return join(
      this.directory,
      createHash('sha256').update(legacyIdentity(key)).digest('hex') + '.json',
    );
  }
  public read(key: PriceKey): RequestPriceOverrides {
    const canonical = this.file(key);
    const legacy = this.legacyFile(key);
    for (const file of canonical === legacy ? [canonical] : [canonical, legacy]) {
      try {
        const entry = storedPriceSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
        return 'deleted' in entry ? { pricingDeleted: true } : entry.rates;
      } catch (error) {
        if (!missing(error)) throw error;
      }
    }
    return {};
  }
  /** 空覆盖即恢复配置默认值。临时文件与目标同目录，读者只能看到完整内容。 */
  public save(input: unknown): void {
    const entry = priceSettingSchema.parse(input);
    const file = this.file(entry);
    if (!Object.keys(entry.rates).length) {
      rmSync(file, { force: true });
      rmSync(this.legacyFile(entry), { force: true });
      return;
    }
    this.write(entry);
  }
  /** 删除与恢复默认不同；内置报价也必须在下次加载和请求计价时保持删除。 */
  public remove(input: unknown): void {
    this.write({ ...priceKeySchema.parse(input), deleted: true });
  }
  /** 同一报价的保存和删除原子替换同一文件。 */
  private write(entry: z.infer<typeof storedPriceSchema>): void {
    const file = this.file(entry);
    mkdirSync(this.directory, { recursive: true });
    const tmp = file + '.' + randomUUID();
    try {
      writeFileSync(tmp, JSON.stringify(entry), { flag: 'wx' });
      renameSync(tmp, file);
    } finally {
      rmSync(tmp, { force: true });
    }
  }
  /** 从定价目录、当前模型配置和自定义条目生成列表；标准短上下文报价仅用于预览。 */
  public list(config: AppConfig['model']): ManagedPrice[] {
    const rows = new Map<string, PriceSetting>();
    const add = (host: string, model: string, currency: PriceSetting['currency']): void => {
      const entry = { provider: host, model, currency, rates: {} };
      rows.set(identity(entry), entry);
    };
    for (const [host, models] of Object.entries(domesticPricingModels))
      for (const model of models) add(host, model, 'CNY');
    for (const [host, models] of Object.entries(legacyPricingModels))
      for (const model of models) add(host, model, 'USD');
    const parsed = URL.parse(config.baseUrl.value);
    const active = parsed && ['http:', 'https:'].includes(parsed.protocol) ? parsed : null;
    for (const model of gatewayPricingModels) {
      if (
        active &&
        !isDomesticModelApi(active.href) &&
        !['api.openai.com', 'api.anthropic.com'].includes(active.host)
      )
        add(
          active.host,
          model,
          model === config.modelName.value
            ? config.costCurrency.value
            : preferredModelCurrency(model, active.href),
        );
      if (model.startsWith('claude-')) add('api.anthropic.com', model, 'USD');
      if (/^(gpt-|o\d|codex-)/u.test(model)) add('api.openai.com', model, 'USD');
    }
    if (active?.host && config.modelName.value)
      add(active.host, config.modelName.value, config.costCurrency.value);
    let files: string[] = [];
    try {
      files = readdirSync(this.directory);
    } catch (error) {
      if (!missing(error)) throw error;
    }
    const stored: {
      name: string;
      entry: z.infer<typeof storedPriceSchema>;
      canonical: boolean;
    }[] = [];
    for (const name of files.filter((name) => name.endsWith('.json'))) {
      let entry: z.infer<typeof storedPriceSchema>;
      const file = join(this.directory, name);
      try {
        entry = storedPriceSchema.parse(JSON.parse(readFileSync(file, 'utf8')));
      } catch (error) {
        if (missing(error)) continue;
        throw error;
      }
      stored.push({ name, entry, canonical: file === this.file(entry) });
    }
    // 同一身份的旧文件先加载，规范文件后加载，保证保存或删除不会被旧大小写条目复活。
    stored.sort(
      (a, b) => Number(a.canonical) - Number(b.canonical) || a.name.localeCompare(b.name),
    );
    for (const { entry } of stored) {
      if ('deleted' in entry) rows.delete(identity(entry));
      else rows.set(identity(entry), entry);
    }
    return [...rows.values()]
      .map((entry) => {
        const configured =
          entry.provider === active?.host &&
          entry.model.toLowerCase() === config.modelName.value?.toLowerCase() &&
          entry.currency === config.costCurrency.value;
        const quote = resolveModelPricing({
          model: entry.model,
          baseUrl: entry.provider === active?.host ? active.href : 'https://' + entry.provider,
          currency: entry.currency,
          requestedAt: Date.now(),
          inputTokens: 1000,
          outputTokens: 100,
          thinking: false,
          ...(configured
            ? {
                inputPrice: config.inputCostPerMillionUsd.value ?? undefined,
                outputPrice: config.outputCostPerMillionUsd.value ?? undefined,
                cacheReadPrice: config.cacheReadPrice.value ?? undefined,
                cacheWritePrice: config.cacheWritePrice.value ?? undefined,
                cacheWrite1hPrice: config.cacheWrite1hPrice.value ?? undefined,
              }
            : {}),
        });
        return { ...entry, defaults: quote.prices };
      })
      .sort((a, b) => a.provider.localeCompare(b.provider) || a.model.localeCompare(b.model));
  }
}
