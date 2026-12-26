import type { ComponentType, ReactNode } from "react";
import type { ElementorDocument, ElementorWidgetElement } from "../schemas/document";
import type { ElementorKit } from "../schemas/kit";
import type { KnownWidgetType, WidgetSettingsMap } from "../schemas/widgets";

export interface ResolvedMedia {
  src: string;
  srcSet?: string;
  sizes?: string;
  width?: number;
  height?: number;
  alt?: string;
  poster?: string;
  posterSrcSet?: string;
  isVideoReplacement?: boolean;
  videoSrc?: string;
  aspectRatio?: string;
}

export interface UnknownWidgetEvent {
  documentId: string;
  elementId: string;
  widgetType: string;
  skin: string;
  hasRawHtml: boolean;
  reason: "unregistered" | "schema-invalid";
}

export interface FormSubmissionPayload {
  formId: string;
  formName: string;
  values: Record<string, string | boolean>;
  honeypot: string;
  formToken?: string;
  sourcePath: string;
}

export interface FormSubmissionResult {
  ok: boolean;
  message?: string;
  redirectTo?: string;
  fieldErrors?: Record<string, string>;
}

/**
 * UI primitive injection seam so `packages/elementor-react/` stays 100% decoupled
 * from host-app shadcn/ui files while letting host apps pass their styled primitives.
 */
export interface ElementorUIComponents {
  Button?: ComponentType<{
    className?: string;
    variant?: "default" | "outline" | "ghost" | "secondary";
    size?: "sm" | "default" | "lg";
    type?: "button" | "submit" | "reset";
    disabled?: boolean;
    onClick?: () => void;
    children?: ReactNode;
    asChild?: boolean;
    "aria-label"?: string;
  }>;
  Card?: ComponentType<{ className?: string; children?: ReactNode }>;
  Input?: ComponentType<React.InputHTMLAttributes<HTMLInputElement>>;
  Textarea?: ComponentType<React.TextareaHTMLAttributes<HTMLTextAreaElement>>;
  Checkbox?: ComponentType<{
    id?: string;
    name?: string;
    checked?: boolean;
    onCheckedChange?: (checked: boolean) => void;
    className?: string;
    "aria-invalid"?: boolean;
    "aria-describedby"?: string;
    "aria-required"?: boolean;
  }>;
  Label?: ComponentType<React.LabelHTMLAttributes<HTMLLabelElement>>;
  Separator?: ComponentType<{ className?: string; orientation?: "horizontal" | "vertical" }>;
  Sheet?: ComponentType<{
    open: boolean;
    onOpenChange: (open: boolean) => void;
    trigger?: ReactNode;
    title?: string;
    contentId?: string;
    onCloseAutoFocus?: (event: Event) => void;
    children: ReactNode;
  }>;
  Dialog?: ComponentType<{
    open: boolean;
    onOpenChange: (open: boolean) => void;
    title?: string;
    onCloseAutoFocus?: (event: Event) => void;
    children: ReactNode;
  }>;
  Accordion?: ComponentType<{
    items: Array<{ id: string; title: string; content: ReactNode }>;
    className?: string;
  }>;
  Tabs?: ComponentType<{
    items: Array<{ id: string; title: string; content: ReactNode }>;
    className?: string;
  }>;
}

export type HostLinkComponent = ComponentType<{
  href: string;
  className?: string;
  target?: string;
  rel?: string;
  title?: string;
  download?: string;
  "aria-label"?: string;
  "aria-current"?: "page" | undefined;
  onClick?: () => void;
  children?: ReactNode;
  [key: `data-${string}`]: string | undefined;
  [key: `aria-${string}`]: string | undefined;
}>;

export interface ElementorRenderContext {
  kit: ElementorKit;
  document: ElementorDocument;
  pathname: string;
  LinkComponent?: HostLinkComponent;
  resolveHref?: (url: string) => string;
  resolveMedia?: (url: string) => ResolvedMedia;
  onFormSubmit?: (payload: FormSubmissionPayload) => Promise<FormSubmissionResult>;
  getFormToken?: (formId: string) => Promise<string | undefined>;
  onUnknownWidget?: (event: UnknownWidgetEvent) => void;
  onPopupOpen?: (popupId: string) => void;
  activePopupId?: string | null;
  popupDialogId?: string;
  renderTemplate?: (templateId: number, templateType?: string) => ReactNode;
  slotContent?: ReactNode;
  customSlots?: Record<string, ReactNode>;
}

export interface WidgetComponentProps<TSettings = Record<string, unknown>> {
  element: ElementorWidgetElement;
  settings: TSettings;
  context: ElementorRenderContext;
  renderChildren: () => ReactNode;
}

export type TypedWidgetRegistry = {
  [K in KnownWidgetType]: ComponentType<WidgetComponentProps<WidgetSettingsMap[K]>>;
};

export type WidgetRegistry = Record<
  string,
  // biome-ignore lint/suspicious/noExplicitAny: heterogeneous widget registry dispatch
  ComponentType<WidgetComponentProps<any>>
>;
