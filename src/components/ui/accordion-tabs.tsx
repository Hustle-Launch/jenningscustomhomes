import * as AccordionPrimitive from "@radix-ui/react-accordion";
import * as TabsPrimitive from "@radix-ui/react-tabs";
import { ChevronDown } from "lucide-react";
import type { ReactNode } from "react";

export function Accordion({
  items,
  className,
}: {
  items: Array<{ id: string; title: string; content: ReactNode }>;
  className?: string;
}) {
  return (
    <AccordionPrimitive.Root
      type="single"
      collapsible
      className={`divide-y divide-border border border-border ${className ?? ""}`}
    >
      {items.map((item) => (
        <AccordionPrimitive.Item key={item.id} value={item.id}>
          <AccordionPrimitive.Header>
            <AccordionPrimitive.Trigger className="flex min-h-[44px] w-full items-center justify-between px-4 py-3 text-left font-medium text-foreground hover:bg-secondary focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring [&[data-state=open]>svg]:rotate-180">
              <span>{item.title}</span>
              <ChevronDown className="h-4 w-4 shrink-0 transition-transform" aria-hidden="true" />
            </AccordionPrimitive.Trigger>
          </AccordionPrimitive.Header>
          <AccordionPrimitive.Content className="px-4 pb-4 text-muted-foreground">
            {item.content}
          </AccordionPrimitive.Content>
        </AccordionPrimitive.Item>
      ))}
    </AccordionPrimitive.Root>
  );
}

export function Tabs({
  items,
  className,
}: {
  items: Array<{ id: string; title: string; content: ReactNode }>;
  className?: string;
}) {
  const defaultVal = items[0]?.id ?? "";
  return (
    <TabsPrimitive.Root defaultValue={defaultVal} className={className}>
      <TabsPrimitive.List className="flex flex-wrap gap-1 border-b border-border">
        {items.map((item) => (
          <TabsPrimitive.Trigger
            key={item.id}
            value={item.id}
            className="min-h-[44px] border-b-2 border-transparent px-4 py-2 text-sm font-medium text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring data-[state=active]:border-primary data-[state=active]:text-primary"
          >
            {item.title}
          </TabsPrimitive.Trigger>
        ))}
      </TabsPrimitive.List>
      {items.map((item) => (
        <TabsPrimitive.Content key={item.id} value={item.id} className="pt-4">
          {item.content}
        </TabsPrimitive.Content>
      ))}
    </TabsPrimitive.Root>
  );
}
