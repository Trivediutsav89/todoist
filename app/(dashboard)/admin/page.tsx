"use client";

import { useEffect, useState } from "react";
import {
  createAdminUser,
  deleteUser,
  getUsers,
  updateAdminUser,
  updateUserRole,
} from "@/actions/admin";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Pagination,
  PaginationContent,
  PaginationItem,
  PaginationLink,
  PaginationNext,
  PaginationPrevious,
} from "@/components/ui/pagination";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Avatar, AvatarFallback } from "@/components/ui/avatar";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { format } from "date-fns";
import { Prisma } from "@/lib/generated/prisma/client";
import { Pencil, Plus, Shield, ShieldOff, Trash2 } from "lucide-react";
import { toast } from "sonner";

type UserWithRoles = Prisma.UserGetPayload<{
  select: {
    id: true;
    name: true;
    email: true;
    createdAt: true;
    updatedAt: true;
    userRoles: {
      include: { role: true };
    };
    _count: {
      select: {
        createdProjects: true;
        assignedTasks: true;
      };
    };
  };
}>;

type UserFormState = {
  name: string;
  email: string;
  password: string;
  role: "ADMIN" | "USER";
};

const EMPTY_FORM: UserFormState = {
  name: "",
  email: "",
  password: "",
  role: "USER",
};

export default function AdminPage() {
  const [users, setUsers] = useState<UserWithRoles[]>([]);
  const [loading, setLoading] = useState(true);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [createOpen, setCreateOpen] = useState(false);
  const [editUser, setEditUser] = useState<UserWithRoles | null>(null);
  const [form, setForm] = useState<UserFormState>(EMPTY_FORM);
  const [issuedSetupToken, setIssuedSetupToken] = useState<string | null>(null);

  async function loadUsers(p = 1, showLoader = true) {
    if (showLoader) setLoading(true);
    const data = await getUsers(p);
    if (data) {
      setUsers(data.users);
      setTotalPages(data.totalPages);
      setPage(data.currentPage);
    } else {
      setUsers([]);
    }
    setLoading(false);
  }

  useEffect(() => {
    let active = true;

    getUsers().then((data) => {
      if (!active) return;

      if (data) {
        setUsers(data.users);
        setTotalPages(data.totalPages);
        setPage(data.currentPage);
      } else {
        setUsers([]);
      }
      setLoading(false);
    });

    return () => {
      active = false;
    };
  }, []);

  function openCreateDialog() {
    setForm(EMPTY_FORM);
    setCreateOpen(true);
  }

  function openEditDialog(user: UserWithRoles) {
    const isAdmin = user.userRoles.some((entry) => entry.role.name === "ADMIN");
    setForm({
      name: user.name,
      email: user.email,
      password: "",
      role: isAdmin ? "ADMIN" : "USER",
    });
    setEditUser(user);
  }

  async function handleCreateUser() {
    const result = await createAdminUser(form);
    if (result.success) {
      toast.success("User created");
      if ("setupToken" in result && result.setupToken) {
        setIssuedSetupToken(result.setupToken);
      }
      setCreateOpen(false);
      setForm(EMPTY_FORM);
      await loadUsers(page, false);
    } else {
      toast.error(result.error);
    }
  }

  async function handleUpdateUser() {
    if (!editUser) return;
    const result = await updateAdminUser(editUser.id, form);
    if (result.success) {
      toast.success("User updated");
      setEditUser(null);
      setForm(EMPTY_FORM);
      await loadUsers(page, false);
    } else {
      toast.error(result.error);
    }
  }

  async function handleRoleChange(userId: string, isCurrentlyAdmin: boolean) {
    const action = isCurrentlyAdmin ? "demote" : "promote";
    const result = await updateUserRole(userId, action);
    if (result.success) {
      toast.success("User role updated");
      await loadUsers(page, false);
    } else {
      toast.error(result.error);
    }
  }

  async function handleDelete(userId: string) {
    if (!confirm("Are you sure? This will delete all user data.")) return;
    const result = await deleteUser(userId);
    if (result.success) {
      toast.success("User deleted");
      await loadUsers(page, false);
    } else {
      toast.error(result.error);
    }
  }

  return (
    <div className="space-y-6 p-8">
      {issuedSetupToken && (
        <div className="rounded-lg border border-amber-300 bg-amber-50 p-4 text-sm text-amber-950">
          <p className="font-semibold">One-time account setup token (shown once)</p>
          <p>
            Deliver this token to the user over a secure channel. It expires in 24 hours and cannot be reused:
          </p>
          <code className="mt-2 block break-all rounded bg-white p-2 font-mono text-xs">
            {issuedSetupToken}
          </code>
          <Button className="mt-2" variant="outline" size="sm" onClick={() => setIssuedSetupToken(null)}>
            I have saved it
          </Button>
        </div>
      )}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-3xl font-bold">Admin Panel</h1>
          <p className="text-sm text-muted-foreground">
            Create users, update roles, and manage platform access.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <Badge variant="outline">{users.length} Users</Badge>
          <Button onClick={openCreateDialog}>
            <Plus className="mr-2 h-4 w-4" />
            New User
          </Button>
        </div>
      </div>

      <div className="rounded-md border bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>User</TableHead>
              <TableHead>Role</TableHead>
              <TableHead>Projects</TableHead>
              <TableHead>Tasks</TableHead>
              <TableHead>Joined</TableHead>
              <TableHead className="text-right">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  Loading users...
                </TableCell>
              </TableRow>
            ) : users.length === 0 ? (
              <TableRow>
                <TableCell colSpan={6} className="py-8 text-center text-muted-foreground">
                  No users found.
                </TableCell>
              </TableRow>
            ) : (
              users.map((user) => {
                const isAdmin = user.userRoles.some((entry) => entry.role.name === "ADMIN");
                return (
                  <TableRow key={user.id}>
                    <TableCell className="flex items-center gap-3">
                      <Avatar className="h-8 w-8">
                        <AvatarFallback>{user.name.charAt(0)}</AvatarFallback>
                      </Avatar>
                      <div className="flex flex-col">
                        <span className="font-medium">{user.name}</span>
                        <span className="text-xs text-muted-foreground">{user.email}</span>
                      </div>
                    </TableCell>
                    <TableCell>
                      <Badge variant={isAdmin ? "default" : "secondary"}>
                        {isAdmin ? "Admin" : "User"}
                      </Badge>
                    </TableCell>
                    <TableCell>{user._count.createdProjects}</TableCell>
                    <TableCell>{user._count.assignedTasks}</TableCell>
                    <TableCell className="text-sm text-muted-foreground">
                      {format(new Date(user.createdAt), "PP")}
                    </TableCell>
                    <TableCell className="text-right">
                      <div className="flex justify-end gap-1">
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => openEditDialog(user)}
                          title="Edit user"
                        >
                          <Pencil className="h-4 w-4" />
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleRoleChange(user.id, isAdmin)}
                          title={isAdmin ? "Demote to user" : "Promote to admin"}
                        >
                          {isAdmin ? (
                            <ShieldOff className="h-4 w-4 text-orange-500" />
                          ) : (
                            <Shield className="h-4 w-4 text-green-600" />
                          )}
                        </Button>
                        <Button
                          variant="ghost"
                          size="icon"
                          onClick={() => handleDelete(user.id)}
                          className="text-red-500 hover:bg-red-50 hover:text-red-700"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </div>
                    </TableCell>
                  </TableRow>
                );
              })
            )}
          </TableBody>
        </Table>
      </div>

      {totalPages > 1 && (
        <Pagination>
          <PaginationContent>
            <PaginationItem>
              <PaginationPrevious
                href="#"
                onClick={(event) => {
                  event.preventDefault();
                  if (page > 1) void loadUsers(page - 1);
                }}
                aria-disabled={page <= 1}
                className={page <= 1 ? "pointer-events-none opacity-50" : "cursor-pointer"}
              />
            </PaginationItem>
            {Array.from({ length: totalPages }).map((_, index) => (
              <PaginationItem key={index}>
                <PaginationLink
                  href="#"
                  isActive={page === index + 1}
                  onClick={(event) => {
                    event.preventDefault();
                    void loadUsers(index + 1);
                  }}
                >
                  {index + 1}
                </PaginationLink>
              </PaginationItem>
            ))}
            <PaginationItem>
              <PaginationNext
                href="#"
                onClick={(event) => {
                  event.preventDefault();
                  if (page < totalPages) void loadUsers(page + 1);
                }}
                aria-disabled={page >= totalPages}
                className={page >= totalPages ? "pointer-events-none opacity-50" : "cursor-pointer"}
              />
            </PaginationItem>
          </PaginationContent>
        </Pagination>
      )}

      <Dialog open={createOpen} onOpenChange={setCreateOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Create User</DialogTitle>
            <DialogDescription>Add a new user and set their access role.</DialogDescription>
          </DialogHeader>
          <UserForm form={form} onChange={setForm} onSubmit={handleCreateUser} submitLabel="Create User" />
        </DialogContent>
      </Dialog>

      <Dialog open={Boolean(editUser)} onOpenChange={(open) => !open && setEditUser(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Edit User</DialogTitle>
            <DialogDescription>Update profile details, password, and permissions.</DialogDescription>
          </DialogHeader>
          <UserForm form={form} onChange={setForm} onSubmit={handleUpdateUser} submitLabel="Save Changes" />
        </DialogContent>
      </Dialog>
    </div>
  );
}

function UserForm({
  form,
  onChange,
  onSubmit,
  submitLabel,
}: {
  form: UserFormState;
  onChange: (value: UserFormState) => void;
  onSubmit: () => void;
  submitLabel: string;
}) {
  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="user-name">Name</Label>
        <Input
          id="user-name"
          value={form.name}
          onChange={(event) => onChange({ ...form, name: event.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="user-email">Email</Label>
        <Input
          id="user-email"
          type="email"
          value={form.email}
          onChange={(event) => onChange({ ...form, email: event.target.value })}
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="user-password">Password</Label>
        <Input
          id="user-password"
          type="password"
          value={form.password}
          onChange={(event) => onChange({ ...form, password: event.target.value })}
          placeholder="Leave blank to keep current password"
        />
      </div>
      <div className="space-y-2">
        <Label>Role</Label>
        <Select
          value={form.role}
          onValueChange={(value) =>
            onChange({ ...form, role: value as UserFormState["role"] })
          }
        >
          <SelectTrigger>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="USER">User</SelectItem>
            <SelectItem value="ADMIN">Admin</SelectItem>
          </SelectContent>
        </Select>
      </div>
      <Button onClick={onSubmit} className="w-full">
        {submitLabel}
      </Button>
    </div>
  );
}
