import { z } from 'zod';

/** 可进入求职日历的招聘活动类型。 */
export const recruitmentScheduleActivityTypeSchema = z.enum([
  'interview',
  'written_exam',
  'assessment',
]);
export type RecruitmentScheduleActivityType = z.infer<typeof recruitmentScheduleActivityTypeSchema>;

/** 日程事实的时间精度；仅日期事实不得伪造为午夜时间。 */
export const recruitmentScheduleTimePrecisionSchema = z.enum([
  'exact_time',
  'date_only',
  'time_range',
  'date_range',
  'unknown',
]);
export type RecruitmentScheduleTimePrecision = z.infer<
  typeof recruitmentScheduleTimePrecisionSchema
>;

/** 日程时间使用的时区来源。 */
export const recruitmentScheduleTimezoneSourceSchema = z.enum([
  'explicit',
  'mailbox_default',
  'not_applicable',
  'unknown',
]);
export type RecruitmentScheduleTimezoneSource = z.infer<
  typeof recruitmentScheduleTimezoneSourceSchema
>;
