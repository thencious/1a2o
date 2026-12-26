import { Link, Section, Text } from "@react-email/components";
import {
  BookingDetails,
  type BookingTimeDetails,
} from "./components/booking-details";
import { BookingEmailLayout } from "./components/booking-email-layout";

export type GuestBookingConfirmationEmailProps = BookingTimeDetails & {
  cancelUrl: string;
  rescheduleUrl: string;
  eventTitle: string;
  guestName: string;
  hostName: string;
  location?: string | null;
  guestNote?: string | null;
  meetingLink?: string | null;
};

export default function GuestBookingConfirmationEmail({
  cancelUrl,
  rescheduleUrl,
  eventTitle,
  guestName,
  hostName,
  location,
  guestNote,
  meetingLink,
  ...timing
}: GuestBookingConfirmationEmailProps) {
  const meetingTitle = `${eventTitle} with ${hostName}`;
  return (
    <BookingEmailLayout
      headline={`Your meeting with ${hostName} is confirmed`}
      subline={timing.formattedTime}
    >
      <Section className="mb-6 rounded-lg border border-green-200 bg-green-50 px-4 py-3">
        <Text className="m-0 text-[13px] font-medium text-green-800">
          You're booked. A calendar invite has been added to your inbox.
        </Text>
      </Section>

      <Text className="mb-1 mt-0 text-[15px] text-gray-900">
        Hi {guestName},
      </Text>
      <Text className="m-0 mb-5 text-[15px] text-gray-900">
        Looking forward to our chat. Here are the details:
      </Text>

      <BookingDetails title={meetingTitle} {...timing}>
        {meetingLink || location ? (
          <Section className="px-6 py-3">
            {meetingLink ? (
              <Text className="m-0 mb-1 text-[13px] text-gray-700">
                Join meeting:{" "}
                <Link
                  href={meetingLink}
                  className="font-mono text-[12px] text-blue-600 underline"
                >
                  {meetingLink}
                </Link>
              </Text>
            ) : null}
            {location && !meetingLink ? (
              <Text className="m-0 text-[13px] text-gray-700">
                Location: <strong>{location}</strong>
              </Text>
            ) : null}
          </Section>
        ) : null}
      </BookingDetails>

      {guestNote ? (
        <Section className="mb-6 rounded-r-lg border-l-[3px] border-blue-600 bg-[#FAFBFD] px-4 py-3">
          <Text className="m-0 text-[11px] font-semibold uppercase tracking-wider text-gray-500">
            Your note
          </Text>
          <Text className="m-0 mt-1 text-[13px] italic text-gray-900">
            "{guestNote}"
          </Text>
        </Section>
      ) : null}

      <Section className="mb-6">
        {meetingLink ? (
          <Link
            href={meetingLink}
            className="mb-2 mr-2 inline-block rounded-md bg-gray-900 px-4 py-2 text-[13px] font-medium text-white no-underline"
          >
            Join meeting
          </Link>
        ) : null}
        <Link
          href={rescheduleUrl}
          className="mb-2 mr-2 inline-block rounded-md border border-gray-200 bg-white px-4 py-2 text-[13px] font-medium text-gray-700 no-underline"
        >
          Reschedule
        </Link>
        <Link
          href={cancelUrl}
          className="mb-2 mr-2 inline-block rounded-md border border-gray-200 bg-white px-4 py-2 text-[13px] font-medium text-gray-700 no-underline"
        >
          Cancel
        </Link>
      </Section>

      <Text className="m-0 mb-1 text-[14px] text-gray-700">See you soon,</Text>
      <Text className="m-0 text-[14px] font-medium text-gray-900">
        {hostName}
      </Text>
    </BookingEmailLayout>
  );
}

GuestBookingConfirmationEmail.PreviewProps = {
  cancelUrl:
    "https://www.getinboxzero.com/book/cancel/example?token=test-token",
  rescheduleUrl:
    "https://www.getinboxzero.com/book/reschedule/example?token=test-token",
  eventTitle: "15 min intro",
  formattedTime: "Thu, Nov 12, 2026 · 10:00 AM",
  guestName: "Sarah Chen",
  hostName: "Elie",
  location: "Google Meet",
  dateMonth: "NOV",
  dateDay: "12",
  dateWeekday: "Thu",
  timeRange: "10:00 AM – 10:15 AM",
  timezoneLabel: "Asia/Jerusalem",
  guestNote:
    "Hey Elie, building a B2B email tool, would love to chat about how you use AI for automation.",
  meetingLink: "https://meet.google.com/abc-defg-hij",
} satisfies GuestBookingConfirmationEmailProps;
