"use client";

import { useMemo, useState, useTransition } from "react";
import { addProjectMember, removeProjectMember } from "@/actions/projects";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { UserPlus, X } from "lucide-react";
import { useServerRefresh } from "@/hooks/use-server-refresh";

interface ProjectMembersDialogProps {
  projectId: string;
  ownerId: string;
  canManage: boolean;
  members: { userId: string; user: { id: string; name: string; email: string } }[];
  availableUsers: { id: string; name: string; email: string }[];
}

export function ProjectMembersDialog({
  projectId,
  ownerId,
  canManage,
  members,
  availableUsers,
}: ProjectMembersDialogProps) {
  const [open, setOpen] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<string>("");
  const [isPending, startTransition] = useTransition();
  const refresh = useServerRefresh();

  const memberIds = useMemo(
    () => new Set(members.map((member) => member.userId)),
    [members],
  );

  const selectableUsers = useMemo(
    () => availableUsers.filter((user) => !memberIds.has(user.id)),
    [availableUsers, memberIds],
  );

  function handleAddMember() {
    if (!selectedUserId) return;

    startTransition(async () => {
      const result = await addProjectMember(projectId, selectedUserId);
      if (result?.success) {
        toast.success("Member added");
        setSelectedUserId("");
        refresh();
      } else {
        toast.error(result?.error || "Failed to add member");
      }
    });
  }

  function handleRemoveMember(userId: string) {
    startTransition(async () => {
      const result = await removeProjectMember(projectId, userId);
      if (result?.success) {
        toast.success("Member removed");
        refresh();
      } else {
        toast.error(result?.error || "Failed to remove member");
      }
    });
  }

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button variant="outline" size="sm">
          <UserPlus className="mr-2 h-4 w-4" />
          Members
        </Button>
      </DialogTrigger>
      <DialogContent className="sm:max-w-[520px]">
        <DialogHeader>
          <DialogTitle>Project Members</DialogTitle>
          <DialogDescription>
            Manage who can collaborate on this project.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-3">
          {members.map((member) => (
            <div
              key={member.userId}
              className="flex items-center justify-between rounded-lg border p-3"
            >
              <div className="flex items-center gap-3">
                <Avatar className="h-9 w-9">
                  <AvatarFallback>{member.user.name.charAt(0)}</AvatarFallback>
                </Avatar>
                <div>
                  <div className="font-medium text-sm">{member.user.name}</div>
                  <div className="text-xs text-muted-foreground">
                    {member.user.email}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {member.userId === ownerId && <Badge>Owner</Badge>}
                {canManage && member.userId !== ownerId && (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    onClick={() => handleRemoveMember(member.userId)}
                    disabled={isPending}
                  >
                    <X className="h-4 w-4" />
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>

        {canManage && (
          <div className="space-y-3 border-t pt-4">
            <div className="font-medium text-sm">Add member</div>
            <div className="flex gap-2">
              <Select value={selectedUserId} onValueChange={setSelectedUserId}>
                <SelectTrigger>
                  <SelectValue placeholder="Select a user" />
                </SelectTrigger>
                <SelectContent>
                  {selectableUsers.length === 0 ? (
                    <SelectItem value="none" disabled>
                      No users available
                    </SelectItem>
                  ) : (
                    selectableUsers.map((user) => (
                      <SelectItem key={user.id} value={user.id}>
                        {user.name}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
              <Button
                type="button"
                onClick={handleAddMember}
                disabled={isPending || !selectedUserId}
              >
                Add
              </Button>
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
