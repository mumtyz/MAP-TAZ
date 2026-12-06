import type { Metadata } from "next";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { ProfileForm } from "@/features/profile/components/profile-form";
import { requireViewer } from "@/features/profile/viewer";

export const metadata: Metadata = { title: "Profile" };

const PROVIDER_LABELS: Record<string, string> = { email: "Email and password", google: "Google" };

export default async function ProfilePage() {
  const { user, profile, name } = await requireViewer();
  const provider = String(user.app_metadata?.provider ?? "email");

  return (
    <div className="mx-auto max-w-2xl space-y-8">
      <h1 className="text-3xl font-semibold tracking-tight">Profile</h1>
      <Card>
        <CardHeader>
          <CardTitle>Your details</CardTitle>
          <CardDescription>
            Signed in with {PROVIDER_LABELS[provider] ?? provider}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm fullName={profile?.full_name ?? name} email={user.email ?? ""} />
        </CardContent>
      </Card>
    </div>
  );
}
