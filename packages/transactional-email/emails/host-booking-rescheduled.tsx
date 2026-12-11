import { Section, Text } from "@react-email/components";
import {
  BookingDetails,
  type BookingTimeDetails,
} from "./components/booking-details";
import { BookingEmailLayout } from "./components/booking-email-layout";

export type HostBookingRescheduledEmailProps = BookingTimeDetails & {
  eventTitle: string;
  previousFormattedTime: string;
  guestEmail: string;
  guestName: string;
  location?: string | null;
};

export default function HostBookingRescheduledEmail({
  eventTitle,
  previousFormattedTime,
  guestEmail,
  guestName,
  location,
  ...timing
}: HostBookingRescheduledEmailProps) {
  return (
    <BookingEmailLayout
      headline={`${guestName} rescheduled their booking`}
      subline={timing.formattedTime}
    >
      <Section className="mb-5 rounded-lg border border-amber-200 bg-amber-50 px-4 py-3">
        <Text className="m-0 text-[13px] text-amber-800">
          Previously: <strong>{previousFormattedTime}</strong>
        </Text>
      </Section>

      <BookingDetails title={eventTitle} {...timing}>
        <Section className="px-6 py-3">
          <Text className="m-0 mb-1 text-[13px] text-gray-700">
            Guest: <strong>{guestName}</strong> ({guestEmail})
          </Text>
          {location ? (
            <Text className="m-0 text-[13px] text-gray-700">
              Location: <strong>{location}</strong>
            </Text>
          ) : null}
        </Section>
      </BookingDetails>

      <Text className="m-0 text-[13px] text-gray-600">
        Your calendar has been updated.
      </Text>
    </BookingEmailLayout>
  );
}

HostBookingRescheduledEmail.PreviewProps = {
  eventTitle: "15 min intro",
  formattedTime: "Fri, Nov 13, 2026 · 10:00 AM",
  previousFormattedTime: "Thu, Nov 12, 2026 · 10:00 AM",
  guestEmail: "sarah@acme.co",
  guestName: "Sarah Chen",
  location: "Google Meet",
  dateMonth: "NOV",
  dateDay: "13",
  dateWeekday: "Fri",
  timeRange: "10:00 AM – 10:15 AM",
  timezoneLabel: "Asia/Jerusalem",
} satisfies HostBookingRescheduledEmailProps;
