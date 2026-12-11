import { Section, Text } from "@react-email/components";
import type { ReactNode } from "react";

export type BookingTimeDetails = {
  formattedTime: string;
  dateMonth?: string;
  dateDay?: string;
  dateWeekday?: string;
  timeRange?: string;
  timezoneLabel?: string;
};
export function BookingDetails({
  title,
  formattedTime,
  dateMonth,
  dateDay,
  dateWeekday,
  timeRange,
  timezoneLabel,
  children,
}: BookingTimeDetails & { title: string; children: ReactNode }) {
  return (
    <Section className="mb-5 overflow-hidden rounded-2xl border border-gray-200">
      <Section className="bg-[#FAFBFD] px-6 py-4">
        <table>
          <tr>
            {dateMonth && dateDay ? (
              <td className="pr-4">
                <Section className="w-[60px] rounded-xl border border-gray-200 bg-white py-1.5 text-center">
                  <Text className="m-0 text-[10px] font-semibold uppercase tracking-wider text-red-600">
                    {dateMonth}
                  </Text>
                  <Text className="m-0 text-[22px] font-semibold leading-none text-gray-900">
                    {dateDay}
                  </Text>
                  {dateWeekday ? (
                    <Text className="m-0 mt-1 text-[10px] text-gray-500">
                      {dateWeekday}
                    </Text>
                  ) : null}
                </Section>
              </td>
            ) : null}
            <td>
              <Text className="m-0 text-[16px] font-medium tracking-tight text-gray-900">
                {title}
              </Text>
              {timeRange || timezoneLabel ? (
                <Text className="m-0 mt-1 text-[13px] text-gray-600">
                  {[timeRange, timezoneLabel].filter(Boolean).join(" · ")}
                </Text>
              ) : (
                <Text className="m-0 mt-1 text-[13px] text-gray-600">
                  {formattedTime}
                </Text>
              )}
            </td>
          </tr>
        </table>
      </Section>
      {children}
    </Section>
  );
}
