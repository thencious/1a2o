"use client";

import { ScrollPreload } from "@inboxzero/mail-ui/ScrollPreload";
import { useColdEmails } from "./useColdEmails";
import { LoadingContent } from "@/components/LoadingContent";
import type { ColdEmailsResponse } from "@/app/api/user/cold-email/route";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DateCell } from "@/app/(app)/[emailAccountId]/assistant/DateCell";
import { AlertBasic } from "@/components/Alert";
import { ViewEmailButton } from "@/components/ViewEmailButton";
import { EmailMessageCellWithData } from "@/components/EmailMessageCell";
import { useAccount } from "@/providers/EmailAccountProvider";

export function ColdEmailRejected() {
  const { coldEmails, isLoading, error, preload } = useColdEmails(true);

  const { userEmail } = useAccount();

  return (
    <LoadingContent loading={isLoading} error={error}>
      {coldEmails.length ? (
        <div>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Email</TableHead>
                <TableHead>AI Reason</TableHead>
                <TableHead>Date</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {coldEmails.map((coldEmail) => (
                <Row key={coldEmail.id} row={coldEmail} userEmail={userEmail} />
              ))}
            </TableBody>
          </Table>

          <ScrollPreload {...preload} />
        </div>
      ) : (
        <NoRejectedColdEmails />
      )}
    </LoadingContent>
  );
}

function Row({
  row,
  userEmail,
}: {
  row: ColdEmailsResponse["coldEmails"][number];
  userEmail: string;
}) {
  return (
    <TableRow key={row.id}>
      <TableCell>
        <EmailMessageCellWithData
          sender={row.fromEmail}
          userEmail={userEmail}
          threadId={row.threadId || ""}
          messageId={row.messageId || ""}
        />
      </TableCell>
      <TableCell>{row.reason || "-"}</TableCell>
      <TableCell>
        <DateCell createdAt={row.createdAt} />
      </TableCell>
      <TableCell>
        <div className="flex items-center justify-end space-x-2">
          <ViewEmailButton
            threadId={row.threadId || ""}
            messageId={row.messageId || ""}
          />
        </div>
      </TableCell>
    </TableRow>
  );
}

function NoRejectedColdEmails() {
  return (
    <div className="p-2">
      <AlertBasic
        title="No emails marked as 'Not a cold email'"
        description="When you mark an AI-detected cold email as 'Not a cold email', it will appear here."
      />
    </div>
  );
}
