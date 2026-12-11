import { finishLinkedInAuthorization } from "@/utils/linkedin/sign-in";

export async function GET(request: Request) {
  const { ok, message } = await finishLinkedInAuthorization(
    new URL(request.url),
  );
  return new Response(message, {
    status: ok ? 200 : 400,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
      "Referrer-Policy": "no-referrer",
    },
  });
}
