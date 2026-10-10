import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import { useState } from "react";
import type { ISkillsService } from "@tcode/services";
import { Button } from "@/components/ui/button.js";
import { Input } from "@/components/ui/input.js";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog.js";
import { useHubSkills } from "@/hooks/useHubSkills.js";

export function HubSkillsMarket({
  service,
  onChanged,
}: {
  service: ISkillsService;
  onChanged: () => void;
}) {
  const { intl } = useTCodeIntl();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const market = useHubSkills(service, open, onChanged);
  const visible =
    market.view?.skills.filter((skill) =>
      `${skill.name} ${skill.description}`.toLowerCase().includes(query.toLowerCase()),
    ) ?? [];
  const removed =
    market.view?.installed.filter(
      (item) => !market.view?.skills.some((skill) => skill.id === item.id),
    ) ?? [];
  return (
    <>
      <Button variant="outline" onClick={() => setOpen(true)}>
        {intl.formatMessage({ id: "hub.skills.open" })}
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          className="max-h-[85vh] max-w-3xl overflow-hidden"
          data-testid="hub-skills-market"
        >
          <DialogHeader>
            <DialogTitle>{intl.formatMessage({ id: "hub.skills.title" })}</DialogTitle>
            <DialogDescription>
              {intl.formatMessage({ id: "hub.skills.description" })}
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2">
            <Input
              aria-label={intl.formatMessage({ id: "hub.skills.search" })}
              placeholder={intl.formatMessage({ id: "hub.skills.placeholder" })}
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            <Button
              variant="outline"
              disabled={Boolean(market.busy)}
              onClick={() => void market.reload()}
            >
              {intl.formatMessage({ id: "hub.skills.refresh" })}
            </Button>
          </div>
          {market.error ? (
            <p role="alert" className="text-destructive">
              {market.error}
            </p>
          ) : null}
          {market.busy ? (
            <p role="status">{intl.formatMessage({ id: "hub.skills.busy" })}</p>
          ) : null}
          <div className="max-h-[55vh] min-w-0 space-y-3 overflow-y-auto">
            {!market.view && !market.error ? (
              <p role="status">{intl.formatMessage({ id: "hub.skills.loading" })}</p>
            ) : null}
            {market.view && !market.view.unavailable && !visible.length ? (
              <p>{intl.formatMessage({ id: "hub.skills.empty" })}</p>
            ) : null}
            {visible.map((skill) => {
              const installed = market.view?.installed.find((item) => item.id === skill.id);
              const current = installed?.sha256 === skill.sha256;
              const supported = skill.platform === market.view?.platform;
              return (
                <article
                  className="min-w-0 space-y-2 rounded-lg border border-border p-4"
                  key={skill.id}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="break-words text-ui-lg font-medium">{skill.name}</h3>
                    <span className="text-ui-sm text-foreground-subtle">{skill.version}</span>
                  </div>
                  <p className="break-words text-ui-base">{skill.description}</p>
                  <p className="text-ui-sm text-foreground-subtle">
                    Windows x64 · {(skill.size / 1048576).toFixed(1)} MB ·{" "}
                    {skill.dependencies.map((dep) => dep.name + " " + dep.version).join("、") ||
                      intl.formatMessage({ id: "hub.skills.none" })}
                  </p>
                  <div className="flex flex-wrap gap-2">
                    <Button
                      disabled={Boolean(market.busy) || current || !supported}
                      onClick={() => void market.mutate(skill.id, skill.sha256)}
                    >
                      {!supported
                        ? intl.formatMessage({ id: "hub.skills.unsupported" })
                        : current
                          ? intl.formatMessage({ id: "hub.skills.installed" })
                          : installed
                            ? intl.formatMessage({ id: "hub.skills.update" })
                            : intl.formatMessage({ id: "hub.skills.install" })}
                    </Button>
                    {installed ? (
                      <Button
                        variant="outline"
                        disabled={Boolean(market.busy)}
                        onClick={() => void market.mutate(skill.id)}
                      >
                        {intl.formatMessage({ id: "hub.skills.remove" })}
                      </Button>
                    ) : null}
                  </div>
                </article>
              );
            })}
            {removed.map((item) => (
              <article key={item.id} className="space-y-2 rounded-lg border border-border p-4">
                <p>
                  {item.id} · {item.version}（
                  {intl.formatMessage({
                    id: market.view?.unavailable ? "hub.skills.local" : "hub.skills.unpublished",
                  })}
                  ）
                </p>
                <Button
                  variant="outline"
                  disabled={Boolean(market.busy)}
                  onClick={() => void market.mutate(item.id)}
                >
                  {intl.formatMessage({ id: "hub.skills.remove" })}
                </Button>
              </article>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
