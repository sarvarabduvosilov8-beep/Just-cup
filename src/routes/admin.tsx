import { useMutation, useQuery, useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Link, createFileRoute, type ErrorComponentProps } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { ScanFace } from "lucide-react";
import { useEffect, useState } from "react";
import { Brand } from "@/components/studio/Brand";
import { GlassButton } from "@/components/liquid-glass/glass-button";
import {
  adminLogin,
  adminLogout,
  beginAdminFaceIdEnrollment,
  beginAdminFaceIdLogin,
  configureTelegramBot,
  deleteAdminFaceIdDevice,
  finishAdminFaceIdEnrollment,
  finishAdminFaceIdLogin,
  getAdminFaceIdDevices,
  getAdminFaceIdStatus,
  getAdminOverview,
} from "@/lib/studio.functions";
import { defaultFaceIdDeviceName, faceIdErrorMessage } from "@/lib/studio/faceid";
import { studioStatusQuery } from "@/lib/studio/status-query";

export const Route = createFileRoute("/admin")({
  loader: ({ context }) => context.queryClient.ensureQueryData(studioStatusQuery),
  head: () => ({
    meta: [
      { title: "Admin — JustCup" },
      { name: "description", content: "JustCup admin kirish sahifasi." },
      { name: "robots", content: "noindex" },
      { property: "og:title", content: "Admin — JustCup" },
      { property: "og:description", content: "JustCup admin kirish sahifasi." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: Admin,
  errorComponent: ({ error }: ErrorComponentProps) => (
    <p className="p-8 text-center text-sm text-muted-foreground">Sahifa ochilmadi{error instanceof Error ? `: ${error.message}` : ""}</p>
  ),
  notFoundComponent: () => <p className="p-8 text-center text-sm text-muted-foreground">Sahifa topilmadi.</p>,
});

function faceIdDateLabel(value: string | null): string {
  return value ? value.slice(0, 10) : "hali ishlatilmagan";
}

function Admin() {
  const queryClient = useQueryClient();
  const { data: status } = useSuspenseQuery(studioStatusQuery);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [faceIdMessage, setFaceIdMessage] = useState<string | null>(null);
  const [faceIdSupport, setFaceIdSupport] = useState<"checking" | "ready" | "unavailable">("checking");
  const [ready, setReady] = useState(false);
  useEffect(() => setReady(true), []);
  useEffect(() => {
    let active = true;
    const check = async () => {
      try {
        const { browserSupportsWebAuthn, platformAuthenticatorIsAvailable } = await import(
          "@simplewebauthn/browser"
        );
        const supported = browserSupportsWebAuthn() && (await platformAuthenticatorIsAvailable());
        if (active) setFaceIdSupport(supported ? "ready" : "unavailable");
      } catch {
        if (active) setFaceIdSupport("unavailable");
      }
    };
    void check();
    return () => {
      active = false;
    };
  }, []);
  const faceIdStatusFn = useServerFn(getAdminFaceIdStatus);
  const faceIdDevicesFn = useServerFn(getAdminFaceIdDevices);
  const beginEnrollmentFn = useServerFn(beginAdminFaceIdEnrollment);
  const finishEnrollmentFn = useServerFn(finishAdminFaceIdEnrollment);
  const beginFaceIdLoginFn = useServerFn(beginAdminFaceIdLogin);
  const finishFaceIdLoginFn = useServerFn(finishAdminFaceIdLogin);
  const deleteFaceIdDeviceFn = useServerFn(deleteAdminFaceIdDevice);
  const faceIdStatus = useQuery({
    queryKey: ["admin-faceid-status"],
    queryFn: () => faceIdStatusFn(),
    enabled: !status.isAdmin,
    staleTime: 30_000,
  });
  const faceIdDevices = useQuery({
    queryKey: ["admin-faceid-devices"],
    queryFn: () => faceIdDevicesFn(),
    enabled: status.isAdmin,
    staleTime: 30_000,
  });
  const overview = useQuery({
    queryKey: ["admin-overview"],
    queryFn: () => getAdminOverview(),
    enabled: status.isAdmin,
    staleTime: 30_000,
  });
  const overviewData = overview.data?.ok ? overview.data.data : null;
  const refresh = async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: studioStatusQuery.queryKey }),
      queryClient.invalidateQueries({ queryKey: ["admin-overview"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-faceid-status"] }),
      queryClient.invalidateQueries({ queryKey: ["admin-faceid-devices"] }),
    ]);
  };

  const loginFn = useServerFn(adminLogin);
  const logoutFn = useServerFn(adminLogout);
  const configureTelegramFn = useServerFn(configureTelegramBot);
  const login = useMutation({
    mutationFn: (value: string) => loginFn({ data: { password: value } }),
    onSuccess: async (result) => {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      setPassword("");
      await refresh();
    },
    onError: () => setError("Kirishda xatolik yuz berdi. Qayta urinib ko‘ring."),
  });
  const faceIdLogin = useMutation({
    mutationFn: async (): Promise<{ ok: true } | { ok: false; error: string }> => {
      const begin = await beginFaceIdLoginFn();
      if (!begin.ok) return begin;
      try {
        const { startAuthentication } = await import("@simplewebauthn/browser");
        const response = await startAuthentication({ optionsJSON: begin.options });
        return await finishFaceIdLoginFn({ data: { response } });
      } catch (loginError) {
        return { ok: false, error: faceIdErrorMessage(loginError) };
      }
    },
    onSuccess: async (result) => {
      if (!result.ok) {
        setError(result.error);
        return;
      }
      setError(null);
      await refresh();
    },
    onError: () => setError("Face ID bilan kirishda xatolik yuz berdi. Qayta urinib ko‘ring."),
  });
  const faceIdEnroll = useMutation({
    mutationFn: async (): Promise<{ ok: true } | { ok: false; error: string }> => {
      const begin = await beginEnrollmentFn();
      if (!begin.ok) return begin;
      try {
        const { startRegistration } = await import("@simplewebauthn/browser");
        const response = await startRegistration({ optionsJSON: begin.options });
        return await finishEnrollmentFn({
          data: { response, deviceName: defaultFaceIdDeviceName(navigator.userAgent) },
        });
      } catch (enrollError) {
        return { ok: false, error: faceIdErrorMessage(enrollError) };
      }
    },
    onSuccess: async (result) => {
      if (!result.ok) {
        setFaceIdMessage(result.error);
        return;
      }
      setFaceIdMessage("Face ID yoqildi. Endi u bilan admin panelga kirishingiz mumkin.");
      await refresh();
    },
    onError: () => setFaceIdMessage("Face ID ni yoqishda xatolik yuz berdi. Qayta urinib ko‘ring."),
  });
  const faceIdDelete = useMutation({
    mutationFn: (id: string) => deleteFaceIdDeviceFn({ data: { id } }),
    onSuccess: async (result) => {
      if (!result.ok) {
        setFaceIdMessage(result.error);
        return;
      }
      setFaceIdMessage("Face ID qurilmasi o‘chirildi.");
      await refresh();
    },
    onError: () => setFaceIdMessage("Face ID qurilmasini o‘chirishda xatolik yuz berdi."),
  });
  const logout = useMutation({ mutationFn: () => logoutFn(), onSuccess: refresh });
  const telegramSetup = useMutation({ mutationFn: () => configureTelegramFn() });

  return (
    <>
      <div className="page-bg" aria-hidden="true" />
      <main className="mx-auto flex min-h-screen w-full max-w-md flex-col gap-4 px-4 pt-5 pb-10">
        <Brand />
        <section className="panel rounded-2xl p-5" data-ready={ready}>
          <h1 className="text-lg font-semibold tracking-tight">Admin</h1>
          {status.isAdmin ? (
            <>
              <p className="mt-1 text-sm text-muted-foreground">
                Kunlik limit yo‘q — cheksiz video yaratib, eksport qilishingiz mumkin.
              </p>
              <GlassButton
                asChild
                material="tinted"
                size="lg"
                className="btn-primary mt-4 w-full rounded-xl text-sm font-semibold"
              >
                <Link to="/" className="justify-center">
                  Studiyaga o‘tish
                </Link>
              </GlassButton>

              <div className="mt-5 border-t border-border pt-5">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold">Oxirgi 7 kun</h2>
                  <GlassButton
                    material="clear"
                    size="sm"
                    pull={false}
                    onClick={() => void overview.refetch()}
                    className="rounded-lg px-3 text-xs font-medium text-muted-foreground"
                  >
                    Yangilash
                  </GlassButton>
                </div>
                {overview.isPending ? (
                  <p className="mt-3 text-sm text-muted-foreground">Statistika yuklanmoqda…</p>
                ) : overviewData ? (
                  <>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <div className="rounded-xl border border-border p-3">
                        <p className="text-xs text-muted-foreground">Jami videolar</p>
                        <p className="mt-1 text-2xl font-semibold tabular-nums">
                          {overviewData.totalVideos}
                        </p>
                      </div>
                      <div className="rounded-xl border border-border p-3">
                        <p className="text-xs text-muted-foreground">Faol foydalanuvchilar</p>
                        <p className="mt-1 text-2xl font-semibold tabular-nums">
                          {overviewData.activeVisitors}
                        </p>
                      </div>
                    </div>
                    <div className="mt-4 flex h-24 items-end gap-2" aria-label="Kunlik video statistikasi">
                      {overviewData.days.map((day) => {
                        const max = Math.max(1, ...overviewData.days.map((item) => item.videos));
                        const height = day.videos === 0 ? 4 : Math.max(8, (day.videos / max) * 88);
                        return (
                          <div key={day.day} className="flex min-w-0 flex-1 flex-col items-center gap-1">
                            <span className="font-mono text-[10px] text-muted-foreground">{day.videos}</span>
                            <div className="w-full rounded-t-md bg-primary/80" style={{ height: `${height}px` }} />
                            <span className="text-[9px] text-muted-foreground">{day.day.slice(5)}</span>
                          </div>
                        );
                      })}
                    </div>
                  </>
                ) : (
                  <p role="status" className="mt-3 text-sm text-muted-foreground">
                    {overview.data?.error ?? "Statistika hozircha mavjud emas."}
                  </p>
                )}
              </div>

              <div className="mt-5 border-t border-border pt-5">
                <h2 className="text-sm font-semibold">Telegram bot</h2>
                <p className="mt-1 text-sm text-muted-foreground">
                  Webhook va bot buyruqlari serverdagi maxfiy kalitlar orqali sozlanadi.
                </p>
                <GlassButton
                  material="tinted"
                  size="lg"
                  onClick={() => telegramSetup.mutate()}
                  disabled={telegramSetup.isPending}
                  className="btn-primary mt-3 w-full rounded-xl text-sm font-semibold disabled:opacity-60"
                >
                  {telegramSetup.isPending ? "Telegram sozlanmoqda…" : "Telegram botni sozlash"}
                </GlassButton>
                {telegramSetup.data && (
                  <p role="status" className="mt-3 text-sm" aria-live="polite">
                    {telegramSetup.data.ok
                      ? telegramSetup.data.commandsConfigured
                        ? "Webhook va buyruqlar muvaffaqiyatli sozlandi."
                        : `Webhook sozlandi. Buyruqlar menyusi: ${telegramSetup.data.detail ?? "tekshirish kerak"}`
                      : `${telegramSetup.data.error}${telegramSetup.data.detail ? ` (${telegramSetup.data.detail})` : ""}`}
                  </p>
                )}
                {telegramSetup.isError && (
                  <p role="alert" className="mt-3 text-sm text-destructive">
                    Telegram sozlamasini tekshirishda xatolik yuz berdi.
                  </p>
                )}
              </div>
              <div className="mt-5 border-t border-border pt-5">
                <div className="flex items-center gap-2">
                  <ScanFace className="size-4 text-muted-foreground" aria-hidden="true" />
                  <h2 className="text-sm font-semibold">Face ID bilan kirish</h2>
                </div>
                <p className="mt-1 text-sm text-muted-foreground">
                  Face ID shu qurilmada saqlanadi va admin panelga parolsiz kirish uchun ishlatiladi.
                </p>
                {faceIdSupport === "unavailable" ? (
                  <p className="mt-3 text-sm text-muted-foreground">
                    Bu brauzerda Face ID mavjud emas. Sahifani Safari yoki Chrome’da ochib qayta urinib
                    ko‘ring.
                  </p>
                ) : (
                  <GlassButton
                    material="tinted"
                    size="lg"
                    onClick={() => {
                      setFaceIdMessage(null);
                      faceIdEnroll.mutate();
                    }}
                    disabled={faceIdEnroll.isPending || faceIdSupport !== "ready"}
                    icon={<ScanFace className="size-4" aria-hidden="true" />}
                    iconPosition="start"
                    className="btn-primary mt-3 w-full rounded-xl text-sm font-semibold disabled:opacity-60"
                  >
                    {faceIdEnroll.isPending ? "Face ID ochilmoqda…" : "Face ID ni yoqish"}
                  </GlassButton>
                )}
                {faceIdDevices.data?.ok && faceIdDevices.data.devices.length > 0 && (
                  <ul className="mt-3 flex flex-col gap-2">
                    {faceIdDevices.data.devices.map((device) => (
                      <li
                        key={device.id}
                        className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-2"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium">{device.name}</p>
                          <p className="text-xs text-muted-foreground">
                            {faceIdDateLabel(device.createdAt)} · oxirgi kirish:{" "}
                            {faceIdDateLabel(device.lastUsedAt)}
                          </p>
                        </div>
                        <GlassButton
                          material="clear"
                          size="sm"
                          pull={false}
                          onClick={() => faceIdDelete.mutate(device.id)}
                          disabled={faceIdDelete.isPending}
                          className="rounded-lg px-3 text-xs font-medium text-muted-foreground hover:text-destructive"
                        >
                          O‘chirish
                        </GlassButton>
                      </li>
                    ))}
                  </ul>
                )}
                {faceIdDevices.data && !faceIdDevices.data.ok && (
                  <p role="alert" className="mt-3 text-sm text-destructive">
                    {faceIdDevices.data.error}
                  </p>
                )}
                {faceIdMessage && (
                  <p role="status" aria-live="polite" className="mt-3 text-sm text-muted-foreground">
                    {faceIdMessage}
                  </p>
                )}
              </div>
              <GlassButton
                material="clear"
                size="md"
                pull={false}
                onClick={() => logout.mutate()}
                disabled={logout.isPending}
                className="mt-5 w-full rounded-xl text-sm font-medium text-muted-foreground hover:text-foreground"
              >
                Chiqish
              </GlassButton>
            </>
          ) : (
            <>
              <form
                className="mt-4 flex flex-col gap-3"
                onSubmit={(event) => {
                  event.preventDefault();
                  login.mutate(password);
                }}
              >
                <label htmlFor="admin-password" className="text-sm text-muted-foreground">
                  Admin paroli
                </label>
                <input
                  id="admin-password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={password}
                  onChange={(event) => setPassword(event.target.value)}
                  className="rounded-xl border border-input bg-background px-4 py-3 text-base outline-hidden focus-visible:ring-2 focus-visible:ring-ring"
                />
                {error && (
                  <p role="alert" className="text-sm text-destructive">
                    {error}
                  </p>
                )}
                <GlassButton
                  type="submit"
                  material="tinted"
                  size="lg"
                  disabled={login.isPending || !ready}
                  className="btn-primary w-full rounded-xl text-sm font-semibold disabled:opacity-60"
                >
                  {login.isPending ? "Tekshirilmoqda…" : "Kirish"}
                </GlassButton>
              </form>
              {faceIdStatus.data?.enabled && (
                <div className="mt-4 flex flex-col gap-2 border-t border-border pt-4">
                  <GlassButton
                    material="clear"
                    size="lg"
                    onClick={() => {
                      setError(null);
                      faceIdLogin.mutate();
                    }}
                    disabled={faceIdLogin.isPending || faceIdSupport !== "ready"}
                    icon={<ScanFace className="size-4" aria-hidden="true" />}
                    iconPosition="start"
                    className="w-full rounded-xl text-sm font-semibold disabled:opacity-60"
                  >
                    {faceIdLogin.isPending ? "Face ID tekshirilmoqda…" : "Face ID bilan kirish"}
                  </GlassButton>
                  {faceIdSupport === "unavailable" && (
                    <p className="text-xs text-muted-foreground">
                      Face ID bu brauzerda mavjud emas. Sahifani Safari yoki Chrome’da oching.
                    </p>
                  )}
                </div>
              )}
            </>
          )}
        </section>
      </main>
    </>
  );
}
