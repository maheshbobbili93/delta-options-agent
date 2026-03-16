import { pgTable, text, varchar, jsonb, timestamp } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

// Snapshots table — stores each option chain fetch
export const snapshots = pgTable("snapshots", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  label: text("label").notNull(),
  underlying: text("underlying").notNull().default("BTC"),
  expiry: text("expiry").notNull(),
  fetchedAt: timestamp("fetched_at").notNull().$defaultFn(() => new Date()),
  data: jsonb("data").notNull(), // full option chain rows
});

export const insertSnapshotSchema = createInsertSchema(snapshots).omit({ id: true, fetchedAt: true });
export type InsertSnapshot = z.infer<typeof insertSnapshotSchema>;
export type Snapshot = typeof snapshots.$inferSelect;

// Scheduled times config
export const scheduledTimes = pgTable("scheduled_times", {
  id: varchar("id", { length: 36 }).primaryKey().$defaultFn(() => crypto.randomUUID()),
  timeIst: text("time_ist").notNull(), // e.g. "09:30"
  underlying: text("underlying").notNull().default("BTC"),
  expiry: text("expiry").notNull().default(""),
  enabled: text("enabled").notNull().default("true"),
});

export const insertScheduledTimeSchema = createInsertSchema(scheduledTimes).omit({ id: true });
export type InsertScheduledTime = z.infer<typeof insertScheduledTimeSchema>;
export type ScheduledTime = typeof scheduledTimes.$inferSelect;

// Option chain row type (used in snapshot.data)
export const optionRowSchema = z.object({
  strike: z.number(),
  callLtp: z.number().nullable(),
  callBid: z.number().nullable(),
  callAsk: z.number().nullable(),
  callIv: z.number().nullable(),
  callDelta: z.number().nullable(),
  callTheta: z.number().nullable(),
  callVega: z.number().nullable(),
  callGamma: z.number().nullable(),
  callOi: z.number().nullable(),
  callVolume: z.number().nullable(),
  callSymbol: z.string().nullable(),
  putLtp: z.number().nullable(),
  putBid: z.number().nullable(),
  putAsk: z.number().nullable(),
  putIv: z.number().nullable(),
  putDelta: z.number().nullable(),
  putTheta: z.number().nullable(),
  putVega: z.number().nullable(),
  putGamma: z.number().nullable(),
  putOi: z.number().nullable(),
  putVolume: z.number().nullable(),
  putSymbol: z.string().nullable(),
  spotPrice: z.number().nullable(),
});
export type OptionRow = z.infer<typeof optionRowSchema>;
