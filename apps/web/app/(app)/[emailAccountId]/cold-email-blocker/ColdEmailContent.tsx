"use client";

import { ColdEmailList } from "@/app/(app)/[emailAccountId]/cold-email-blocker/ColdEmailList";
import { Card } from "@/components/ui/card";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ColdEmailRejected } from "@/app/(app)/[emailAccountId]/cold-email-blocker/ColdEmailRejected";
import { ColdEmailTest } from "@/app/(app)/[emailAccountId]/cold-email-blocker/ColdEmailTest";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { useRules } from "@/hooks/useRules";
import { SystemType } from "@/generated/prisma/enums";
import { RuleDialog } from "../assistant/RuleDialog";
import { useAccount } from "@/providers/EmailAccountProvider";
import { MessageText } from "@/components/Typography";

export function ColdEmailContent({ searchParam }: { searchParam?: string }) {
  const { emailAccountId } = useAccount();
  const { data, mutate } = useRules(emailAccountId);
  const setting = data?.find((r) => r.systemType === SystemType.COLD_EMAIL);
  const [editing, setEditing] = useState(false);

  return (
    <Tabs defaultValue="cold-emails" searchParam={searchParam}>
      <TabsList>
        <TabsTrigger value="cold-emails">Cold Emails</TabsTrigger>
        <TabsTrigger value="rejected">Marked Not Cold</TabsTrigger>
        <TabsTrigger value="test">Test</TabsTrigger>
        <TabsTrigger value="settings">Settings</TabsTrigger>
      </TabsList>

      <TabsContent value="test" className="mb-10">
        <ColdEmailTest />
      </TabsContent>

      <TabsContent value="cold-emails" className="mb-10">
        <Card>
          <ColdEmailList />
        </Card>
      </TabsContent>
      <TabsContent value="rejected" className="mb-10">
        <Card>
          <ColdEmailRejected />
        </Card>
      </TabsContent>

      <TabsContent value="settings" className="mb-10">
        {setting && !setting.organizationRuleId ? (
          <>
            <Button variant="outline" onClick={() => setEditing(true)}>
              Edit screening settings
            </Button>
            {editing && (
              <RuleDialog
                ruleId={setting.id}
                isOpen
                onClose={() => setEditing(false)}
                onSuccess={() => mutate()}
              />
            )}
          </>
        ) : (
          <MessageText className="my-4">
            {setting?.organizationRuleId
              ? "Managed by your organization."
              : "Enable screening in Cold Emails."}
          </MessageText>
        )}
      </TabsContent>
    </Tabs>
  );
}
