"use client";

import { TabSelect } from "@/components/TabSelect";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { HorizontalBarChart } from "@/components/charts/HorizontalBarChart";
import { useState } from "react";
interface BarListCardProps {
  icon: React.ReactNode;
  tabs: {
    id: string;
    label: string;
    data: { name: string; value: number; href?: string; target?: string }[];
  }[];
  title: string;
}

export function BarListCard({ tabs, icon, title }: BarListCardProps) {
  const [selected, setSelected] = useState<string | null>(
    tabs?.length > 0 ? tabs[0]?.id : null,
  );

  const selectedTabData = tabs.find((d) => d.id === selected)?.data || [];

  return (
    <Card className="h-full bg-background relative overflow-x-hidden w-full max-w-full">
      <CardHeader className="p-0 overflow-x-hidden">
        <div className="px-3 sm:px-5 flex items-center justify-between border-b border-neutral-200 min-w-0 gap-2">
          <div className="min-w-0 flex-1">
            <TabSelect
              options={tabs.map((d) => ({ id: d.id, label: d.label }))}
              onSelect={(id: string) => setSelected(id)}
              selected={selected}
            />
          </div>
          <div className="flex items-center gap-1 sm:gap-2 flex-shrink-0">
            {icon}
            <p className="text-xs text-muted-foreground whitespace-nowrap">
              {title.toUpperCase()}
            </p>
          </div>
        </div>
      </CardHeader>
      <CardContent
        key={selectedTabData.length ? selected : "empty"}
        className="relative h-[330px] w-full max-w-full overflow-y-auto overflow-x-hidden p-3 sm:p-5"
      >
        {selectedTabData.length === 0 ? (
          <div className="absolute inset-0 flex items-center justify-center z-30 pointer-events-none">
            <div className="text-center space-y-2 px-4">
              <div className="text-muted-foreground text-sm">
                No data available
              </div>
              <p className="text-xs text-muted-foreground/70">
                Select a different time period to view statistics
              </p>
            </div>
          </div>
        ) : (
          <HorizontalBarChart data={selectedTabData} />
        )}
      </CardContent>
    </Card>
  );
}
