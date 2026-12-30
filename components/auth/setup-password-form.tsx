"use client";

import { useActionState } from "react";
import Link from "next/link";
import { completeAccountSetup } from "@/actions/auth";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export function SetupPasswordForm() {
  const [state, formAction, isPending] = useActionState(completeAccountSetup, undefined);

  return (
    <Card className="border-0 bg-card/95 shadow-2xl backdrop-blur-sm">
      <CardHeader className="space-y-1 text-center">
        <CardTitle className="text-2xl font-bold tracking-tight">Set your password</CardTitle>
        <CardDescription>
          Enter the one-time setup token delivered by your administrator and choose a strong password.
        </CardDescription>
      </CardHeader>
      <form action={formAction}>
        <CardContent className="space-y-4">
          {state?.error && (
            <div className="rounded-md bg-destructive/10 p-3 text-sm text-destructive">
              {state.error}
            </div>
          )}
          {state?.success && (
            <div className="rounded-md bg-emerald-500/10 p-3 text-sm text-emerald-700">
              Password set successfully. You can now sign in.
            </div>
          )}

          <div className="space-y-2">
            <Label htmlFor="token">One-time setup token</Label>
            <Input id="token" name="token" required disabled={isPending} autoComplete="off" />
          </div>
          <div className="space-y-2">
            <Label htmlFor="password">New password</Label>
            <Input
              id="password"
              name="password"
              type="password"
              required
              disabled={isPending}
              autoComplete="new-password"
              placeholder="At least 12 characters, 3 of 4 character types"
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <Input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              required
              disabled={isPending}
              autoComplete="new-password"
            />
          </div>
        </CardContent>
        <CardFooter className="flex flex-col space-y-4">
          <Button type="submit" className="w-full" disabled={isPending}>
            {isPending ? "Setting password..." : "Complete setup"}
          </Button>
          <Link href="/login" className="text-sm text-muted-foreground hover:underline">
            Back to sign in
          </Link>
        </CardFooter>
      </form>
    </Card>
  );
}
