"use client";

import { toast } from "sonner";

import { useRef, useState } from "react";
import { createProject } from "@/actions/projects";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Plus } from "lucide-react";
import { useServerRefresh } from "@/hooks/use-server-refresh";

export function CreateProjectDialog() {
  const [open, setOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [requestId, setRequestId] = useState(() => crypto.randomUUID());
  const formRef = useRef<HTMLFormElement>(null);
  const refresh = useServerRefresh();

  // Manual form handling or useActionState?
  // Let's use simple onSubmit for now as useActionState requires form action directly on form usually.
  // Or stick to the pattern used in auth forms.

  async function handleSubmit(formData: FormData) {
    if (submitting) return;
    setSubmitting(true);
    formData.set("requestId", requestId);
    try {
      const result = await createProject(formData);
      if (result?.success) {
        toast.success("Project created");
        setOpen(false);
        formRef.current?.reset();
        refresh();
      } else if (result?.error) {
        toast.error(result.error);
      }
    } catch {
      toast.error("Failed to create project");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpen(next);
        // A new dialog session is a new logical request.
        if (next) setRequestId(crypto.randomUUID());
      }}
    >
      <DialogTrigger asChild>
        <Button>
          <Plus className="mr-2 h-4 w-4" />
          New Project
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Create Project</DialogTitle>
          <DialogDescription>
            Create a new project to organize your tasks.
          </DialogDescription>
        </DialogHeader>
        <form ref={formRef} action={handleSubmit}>
          <div className="grid gap-4 py-4">
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="name" className="text-right">
                Name
              </Label>
              <Input id="name" name="name" className="col-span-3" required />
            </div>
            <div className="grid grid-cols-4 items-center gap-4">
              <Label htmlFor="description" className="text-right">
                Description
              </Label>
              <Input
                id="description"
                name="description"
                className="col-span-3"
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="submit" disabled={submitting}>Create Project</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
