import { ChevronDown, Laptop, Monitor } from "lucide-react";
import { Button } from "@/components/ui/button.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { useTCodeIntl } from "@/i18n/IntlProvider.js";
import type { WorktreeDevice } from "./worktreeDevices.js";

export function WorktreeDeviceMenu({
  devices,
  selectedKey,
  onSelect,
}: {
  devices: readonly WorktreeDevice[];
  selectedKey: string;
  onSelect(key: string): void;
}) {
  if (devices.length <= 1) {
    return null;
  }
  const selected = devices.find((device) => device.key === selectedKey) ?? devices[0];
  if (!selected) {
    return null;
  }
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="outline"
          size="default"
          data-testid="settings-worktrees-device-trigger"
          className="min-w-0 max-w-full rounded-full"
        >
          {selected.kind === "local" ? (
            <Monitor className="size-4 shrink-0" aria-hidden="true" />
          ) : (
            <Laptop className="size-4 shrink-0" aria-hidden="true" />
          )}
          <span className="min-w-0 max-w-48 truncate">{selected.label}</span>
          <ChevronDown className="size-4 shrink-0 text-foreground-subtlest" aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-64 max-w-[calc(100vw-2rem)]">
        <DropdownMenuRadioGroup value={selectedKey} onValueChange={onSelect}>
          {devices.map((device) => (
            <DropdownMenuRadioItem key={device.key} value={device.key}>
              <span className="flex min-w-0 flex-col">
                <span className="truncate">{device.label}</span>
                {device.kind === "remote" ? (
                  <span className="truncate text-ui-xs text-foreground-subtle">
                    {device.subtitle}
                  </span>
                ) : null}
              </span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

export function UnsupportedWorktreeDeviceNotice() {
  const { intl } = useTCodeIntl();
  return (
    <div
      data-testid="worktrees-device-unsupported"
      className="rounded-xl border border-dashed border-border px-4 py-3 text-ui-base text-foreground-subtle"
    >
      {intl.formatMessage({ id: "git.managedWorktree.manage.unsupportedDevice" })}
    </div>
  );
}
