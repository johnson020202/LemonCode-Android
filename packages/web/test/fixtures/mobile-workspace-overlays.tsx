import { useState } from "react";
import { createRoot } from "react-dom/client";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog.js";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog.js";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu.js";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover.js";
import { CommandCenterDialog } from "@/command-center/CommandCenterDialog.js";
import { ServiceProvider } from "@/hooks/useServices.js";
import { StoreProvider } from "@/store/StoreProvider.js";
import { LCodeIntlProvider } from "@/i18n/IntlProvider.js";
import { services } from "./mobile-layout-data.js";
import "@/styles.css";

const rows = Array.from({ length: 12 }, (_, index) => `Workspace item ${index + 1}`);
const description = [...rows, "longUnbrokenWorkspaceIdentifier".repeat(12)].join("\n");

function Fixture() {
  const [result, setResult] = useState("");
  const [popoverOpen, setPopoverOpen] = useState(false);
  const [commandsOpen, setCommandsOpen] = useState(false);
  return (
    <main className="flex flex-wrap gap-2 p-3 [--ui-font-size:20px]">
      <Dialog>
        <DialogTrigger>Open dialog</DialogTrigger>
        <DialogContent>
          <DialogTitle>Workspace content</DialogTitle>
          <DialogDescription className="whitespace-pre-line">{description}</DialogDescription>
          <DialogFooter>
            <DialogClose onClick={() => setResult("dialog")}>Finish dialog</DialogClose>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <AlertDialog>
        <AlertDialogTrigger>Open alert</AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogTitle>Workspace confirmation</AlertDialogTitle>
          <AlertDialogDescription>{description}</AlertDialogDescription>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel alert</AlertDialogCancel>
            <AlertDialogAction onClick={() => setResult("alert")}>Finish alert</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      <Popover open={popoverOpen} onOpenChange={setPopoverOpen}>
        <PopoverTrigger>Open popover</PopoverTrigger>
        <PopoverContent className="w-96 [--ui-font-size:20px]">
          {rows.map((label) => (
            <p key={label}>{label}</p>
          ))}
          <button
            type="button"
            onClick={() => {
              setResult("popover");
              setPopoverOpen(false);
            }}
          >
            Finish popover
          </button>
        </PopoverContent>
      </Popover>
      <DropdownMenu>
        <DropdownMenuTrigger>Open menu</DropdownMenuTrigger>
        <DropdownMenuContent>
          <DropdownMenuSub>
            <DropdownMenuSubTrigger>Workspace options</DropdownMenuSubTrigger>
            <DropdownMenuSubContent>
              {rows.map((label) => (
                <DropdownMenuItem key={label}>{label}</DropdownMenuItem>
              ))}
              <DropdownMenuItem onSelect={() => setResult("menu")}>Finish menu</DropdownMenuItem>
            </DropdownMenuSubContent>
          </DropdownMenuSub>
        </DropdownMenuContent>
      </DropdownMenu>
      <button type="button" onClick={() => setCommandsOpen(true)}>
        Open commands
      </button>
      <CommandCenterDialog
        commands={rows.map((titleId, index) => ({
          id: titleId,
          titleId,
          keywords: [],
          sectionId: "chat",
          icon: "settings",
          run: () => setResult(`command-${index + 1}`),
        }))}
        open={commandsOpen}
        workspaceAbsPath="/fixture"
        workspaceTabs={[]}
        onOpenChange={setCommandsOpen}
        onSelectTask={() => {}}
        onOpenCodeViewer={() => {}}
      />
      <output data-testid="result">{result}</output>
    </main>
  );
}

document.documentElement.style.setProperty("--ui-font-size", "20px");
createRoot(document.getElementById("root")!).render(
  <ServiceProvider services={services}>
    <StoreProvider broadcastService={services.broadcastService}>
      <LCodeIntlProvider initialLocale="en-US">
        <Fixture />
      </LCodeIntlProvider>
    </StoreProvider>
  </ServiceProvider>,
);
