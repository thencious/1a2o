import { Section, Text } from "@react-email/components";
import {
  BookingDetails,
  type BookingTimeDetails,
} from "./components/booking-details";
import { BookingEmailLayout } from "./components/booking-email-layout";

export type HostBookingConfirmationEmailProps = BookingTimeDetails & {
  eventTitle: string;
  guestEmail: string;
  guestName: string;
  location?: string | null;
  guestNote?: string | null;
};

export default function HostBookingConfirmationEmail({
  eventTitle,
  guestEmail,
  guestName,
  location,
  guestNote,
  ...timing
}: HostBookingConfirmationEmailProps) {
  return (
    <BookingEmailLayout
      headline={`New booking from ${guestName}`}
      subline={timing.formattedTime}
    >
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

      {guestNote ? (
        <Section className="mb-6 rounded-r-lg border-l-[3px] border-blue-600 bg-[#FAFBFD] px-4 py-3">
          <Text className="m-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Their note
          </Text>
          <Text className="m-0 mt-1 text-[13px] italic text-gray-900">
            "{guestNote}"
          </Text>
        </Section>
      ) : null}

      <Text className="m-0 text-[13px] text-gray-600">
        The calendar provider will send the invite to attendees.
      </Text>
    </BookingEmailLayout>
  );
}

HostBookingConfirmationEmail.PreviewProps = {
  eventTitle: "15 min intro",
  formattedTime: "Thu, Nov 12, 2026 · 10:00 AM",
  guestEmail: "sarah@acme.co",
  guestName: "Sarah Chen",
  location: "Google Meet",
  dateMonth: "NOV",
  dateDay: "12",
  dateWeekday: "Thu",
  timeRange: "10:00 AM – 10:15 AM",
  timezoneLabel: "Asia/Jerusalem",
  guestNote:
    "Hey Elie, building a B2B email tool, would love to chat about how you use AI for automation.",
} satisfies HostBookingConfirmationEmailProps;
