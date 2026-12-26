import {
  createDefaultRegistry,
  type ElementorDocument,
  ElementorDocumentRenderer,
  type ElementorUIComponents,
  type FormSubmissionPayload,
  type FormSubmissionResult,
  type HostLinkComponent,
} from "@hustle-launch/elementor-react";
import { Link } from "@tanstack/react-router";
import type { ReactNode } from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Accordion, Tabs } from "@/components/ui/accordion-tabs";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, Sheet } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Separator } from "@/components/ui/separator";
import { Textarea } from "@/components/ui/textarea";
import { jenningsFooter, jenningsHeader, jenningsKit, jenningsPopup } from "@/lib/elementor-chrome";
import { issueFormToken, submitContactForm } from "@/lib/form-server";
import { resolveJenningsHref, resolveJenningsMedia } from "@/lib/media-manifest";

const STATIC_EXT_REGEX = /\.[a-z0-9]{2,6}$/i;

export const TanStackHostLink: HostLinkComponent = ({ href, children, ...rest }) => {
  if (href.startsWith("/") && !href.startsWith("//")) {
    const parsed = new URL(href, "https://jennings.local");
    const isInternalRoute =
      !parsed.pathname.startsWith("/images/") &&
      !parsed.pathname.startsWith("/videos/") &&
      !parsed.pathname.startsWith("/api/") &&
      !STATIC_EXT_REGEX.test(parsed.pathname);

    if (isInternalRoute) {
      const searchObj: Record<string, string> = {};
      parsed.searchParams.forEach((v, k) => {
        searchObj[k] = v;
      });
      const hasSearch = Object.keys(searchObj).length > 0;
      return (
        <Link
          to={parsed.pathname as never}
          search={hasSearch ? (searchObj as never) : undefined}
          hash={parsed.hash ? parsed.hash.slice(1) : undefined}
          {...(rest as Record<string, unknown>)}
        >
          {children}
        </Link>
      );
    }
  }
  return (
    <a href={href} {...rest}>
      {children}
    </a>
  );
};

const SHADCN_UI_COMPONENTS: ElementorUIComponents = {
  Button,
  Card,
  Input,
  Textarea,
  Checkbox,
  Label,
  Separator,
  Dialog,
  Sheet,
  Accordion,
  Tabs,
};

export const jenningsWidgetRegistry = createDefaultRegistry({
  components: SHADCN_UI_COMPONENTS,
});

async function handleElementorFormSubmit(
  payload: FormSubmissionPayload,
): Promise<FormSubmissionResult> {
  const rawValues = payload.values;
  const name = String(rawValues.name ?? rawValues.field_0 ?? "").trim();
  const phone = String(
    rawValues.field_9d902d5 ?? rawValues.phone ?? rawValues.field_1 ?? "",
  ).trim();
  const email = String(rawValues.email ?? rawValues.field_2 ?? "").trim();
  const message = String(rawValues.message ?? rawValues.field_3 ?? "").trim();

  const res = await submitContactForm({
    data: {
      name: name || undefined,
      phone: phone || undefined,
      email,
      message: message || undefined,
      website_url: payload.honeypot,
      formToken: payload.formToken,
      sourcePath: payload.sourcePath,
    },
  });

  if (res.fieldErrors?.phone && !res.fieldErrors.field_9d902d5) {
    return {
      ...res,
      fieldErrors: {
        ...res.fieldErrors,
        field_9d902d5: res.fieldErrors.phone,
      },
    };
  }
  return res;
}

async function fetchFormToken(_formId: string): Promise<string | undefined> {
  const res = await issueFormToken({
    data: { formId: "contact" },
  });
  return res.token;
}

interface ElementorPageViewProps {
  pageDoc: ElementorDocument;
  pathname: string;
  showChrome?: boolean;
  customSlots?: Record<string, ReactNode>;
}

const MOBILE_POPUP_DIALOG_ID = "jch-mobile-nav-drawer";
const IS_CLIENT = typeof window !== "undefined";

export function ElementorPageView({
  pageDoc,
  pathname,
  showChrome = true,
  customSlots,
}: ElementorPageViewProps) {
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const lastPopupTriggerRef = useRef<HTMLElement | null>(null);
  const popupIdStr = String(jenningsPopup.postId);

  // Close mobile drawer on route change
  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const handlePopupOpen = useCallback(
    (popupId: string) => {
      if (popupId !== popupIdStr && popupId !== "default") return;
      if (typeof document !== "undefined" && document.activeElement instanceof HTMLElement) {
        lastPopupTriggerRef.current = document.activeElement;
      }
      setMobileMenuOpen(true);
    },
    [popupIdStr],
  );

  const isCanvas =
    !showChrome ||
    pageDoc.pageSettings.template === "elementor_canvas" ||
    pageDoc.docType === "landing-page";

  const activePopupId = mobileMenuOpen ? popupIdStr : null;

  const renderEmbeddedTemplate = useCallback(
    (templateId: number, templateType?: string): ReactNode => {
      if (templateId === jenningsHeader.postId || templateType === "header") {
        return (
          <header className="w-full">
            <ElementorDocumentRenderer
              document={jenningsHeader}
              kit={jenningsKit}
              registry={jenningsWidgetRegistry}
              pathname={pathname}
              skipValidation={IS_CLIENT}
              LinkComponent={TanStackHostLink}
              resolveHref={resolveJenningsHref}
              resolveMedia={resolveJenningsMedia}
              onPopupOpen={handlePopupOpen}
              activePopupId={activePopupId}
              popupDialogId={MOBILE_POPUP_DIALOG_ID}
            />
          </header>
        );
      }
      if (templateId === jenningsFooter.postId || templateType === "footer") {
        return (
          <footer>
            <ElementorDocumentRenderer
              document={jenningsFooter}
              kit={jenningsKit}
              registry={jenningsWidgetRegistry}
              pathname={pathname}
              skipValidation={IS_CLIENT}
              LinkComponent={TanStackHostLink}
              resolveHref={resolveJenningsHref}
              resolveMedia={resolveJenningsMedia}
              onFormSubmit={handleElementorFormSubmit}
              getFormToken={fetchFormToken}
              onPopupOpen={handlePopupOpen}
              activePopupId={activePopupId}
              popupDialogId={MOBILE_POPUP_DIALOG_ID}
            />
          </footer>
        );
      }
      return null;
    },
    [pathname, handlePopupOpen, activePopupId],
  );

  const pageRenderer = (
    <ElementorDocumentRenderer
      document={pageDoc}
      kit={jenningsKit}
      registry={jenningsWidgetRegistry}
      pathname={pathname}
      emitKitStyles={isCanvas}
      skipValidation={IS_CLIENT}
      LinkComponent={TanStackHostLink}
      resolveHref={resolveJenningsHref}
      resolveMedia={resolveJenningsMedia}
      onFormSubmit={handleElementorFormSubmit}
      getFormToken={fetchFormToken}
      onPopupOpen={handlePopupOpen}
      activePopupId={activePopupId}
      popupDialogId={MOBILE_POPUP_DIALOG_ID}
      renderTemplate={renderEmbeddedTemplate}
      customSlots={customSlots}
    />
  );

  return (
    <div className="elementor-page-root min-h-screen bg-[#fafafa]">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[10001] focus:bg-primary focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-primary-foreground"
      >
        Skip to main content
      </a>

      {!isCanvas ? (
        <header className="relative z-40 w-full bg-white">
          <ElementorDocumentRenderer
            document={jenningsHeader}
            kit={jenningsKit}
            registry={jenningsWidgetRegistry}
            pathname={pathname}
            emitKitStyles
            skipValidation={IS_CLIENT}
            LinkComponent={TanStackHostLink}
            resolveHref={resolveJenningsHref}
            resolveMedia={resolveJenningsMedia}
            onPopupOpen={handlePopupOpen}
            activePopupId={activePopupId}
            popupDialogId={MOBILE_POPUP_DIALOG_ID}
          />
        </header>
      ) : null}

      {isCanvas ? (
        pageRenderer
      ) : (
        <main id="main-content" tabIndex={-1} className="focus:outline-none">
          {pageRenderer}
        </main>
      )}

      {!isCanvas ? (
        <footer>
          <ElementorDocumentRenderer
            document={jenningsFooter}
            kit={jenningsKit}
            registry={jenningsWidgetRegistry}
            pathname={pathname}
            skipValidation={IS_CLIENT}
            LinkComponent={TanStackHostLink}
            resolveHref={resolveJenningsHref}
            resolveMedia={resolveJenningsMedia}
            onFormSubmit={handleElementorFormSubmit}
            getFormToken={fetchFormToken}
            onPopupOpen={handlePopupOpen}
            activePopupId={activePopupId}
            popupDialogId={MOBILE_POPUP_DIALOG_ID}
          />
        </footer>
      ) : null}

      {/* Mobile / Tablet Navigation Popup Drawer (Elementor Popup #369) */}
      <Sheet
        open={mobileMenuOpen}
        onOpenChange={setMobileMenuOpen}
        contentId={MOBILE_POPUP_DIALOG_ID}
        onCloseAutoFocus={(event) => {
          if (lastPopupTriggerRef.current) {
            event.preventDefault();
            lastPopupTriggerRef.current.focus();
          }
        }}
        title="Jennings Custom Homes Navigation"
      >
        <div
          onClick={(e) => {
            if ((e.target as HTMLElement).closest("a")) {
              setMobileMenuOpen(false);
            }
          }}
        >
          <ElementorDocumentRenderer
            document={jenningsPopup}
            kit={jenningsKit}
            registry={jenningsWidgetRegistry}
            pathname={pathname}
            skipValidation={IS_CLIENT}
            LinkComponent={TanStackHostLink}
            resolveHref={resolveJenningsHref}
            resolveMedia={resolveJenningsMedia}
          />
        </div>
      </Sheet>
    </div>
  );
}
