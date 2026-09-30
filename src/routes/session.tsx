import { createFileRoute, Link, useRouter } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { useMutation, useQuery } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState } from "react";
import { ArrowLeft } from "lucide-react";
import { toast } from "sonner";

import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { SessionMeta } from "@/components/SessionMeta";
import { PresentationWheel, type RollState } from "@/components/PresentationWheel";
import { PresentationScreen } from "@/components/PresentationScreen";
import { ReviewForm } from "@/components/ReviewForm";
import {
  getSessionData,
  pickNextRoll,
  recordPresentation,
  saveAbsentees,
  setStudentTopic,
  submitReview,
} from "@/lib/presento.functions";

import type { ReviewGrade } from "@/lib/review";

import { resolveCurrentSession } from "@/lib/timetable";

export const Route = createFileRoute("/session")({
  head: () => ({
    meta: [
      { title: "Presentation Session — Presento" },
      {
        name: "description",
        content:
          "Mark absentees, spin the roll-number wheel, run the two-minute presentation timer and record the teacher review.",
      },
      { property: "og:title", content: "Presentation Session — Presento" },
      {
        property: "og:description",
        content: "Run today's classroom presentation session from start to review.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: SessionPage,
});

type Stage = "absent" | "wheel" | "screen" | "review";

function RollList({
  title,
  empty,
  rows,
  action,
}: {
  title: string;
  empty: string;
  rows: { roll_no: number; name: string }[];
  action?: (row: { roll_no: number; name: string }) => React.ReactNode;
}) {
  return (
    <div className="rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5">
      <div className="flex items-baseline justify-between gap-2">
        <h2 className="min-w-0 truncate text-sm font-medium">{title}</h2>
        <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
          {rows.length}
        </span>
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 text-xs text-muted-foreground">{empty}</p>
      ) : (
        <ul className="mt-3 max-h-56 space-y-1.5 overflow-auto text-sm">
          {rows.map((r) => (
            <li
              key={r.roll_no}
              className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-2 border-b border-border pb-1.5"
            >
              <span className="flex min-w-0 gap-2">
                <span className="w-7 shrink-0 tabular-nums text-muted-foreground">
                  {r.roll_no}
                </span>
                <span className="truncate">{r.name}</span>
              </span>
              {action ? <span className="shrink-0">{action(r)}</span> : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AbsenteeGrid({
  rolls,
  students,
  absent,
  presented,
  repeat,
  disabled,
  onToggle,
}: {
  rolls: number[];
  students: { roll_no: number; name: string }[];
  absent: number[];
  presented: Set<number>;
  repeat: Set<number>;
  disabled: boolean;
  onToggle: (roll: number) => void;
}) {
  return (
    <div
      role="group"
      aria-label="Absent roll numbers"
      className="grid max-h-64 grid-cols-6 gap-1.5 overflow-y-auto pr-1 sm:grid-cols-8 lg:grid-cols-10"
    >
      {rolls.map((r) => {
        const isAbsent = absent.includes(r);
        const hasPresented = presented.has(r);
        const needsRepeat = repeat.has(r);
        // Students who already presented cannot be added to the absent list.
        const locked = hasPresented && !needsRepeat && !isAbsent;
        const student = students.find((s) => s.roll_no === r);
        const note = isAbsent
          ? " · marked absent"
          : hasPresented
            ? needsRepeat
              ? " · already presented, re-presentation pending"
              : " · already presented"
            : "";
        return (
          <button
            key={r}
            type="button"
            aria-pressed={isAbsent}
            disabled={disabled || locked}
            title={student ? `${r} — ${student.name}${note}` : `${r}${note}`}
            onClick={() => onToggle(r)}
            className={
              "inline-flex h-9 items-center justify-center rounded-md border text-xs font-medium tabular-nums transition-colors disabled:cursor-not-allowed disabled:opacity-60 " +
              (isAbsent
                ? "border-destructive/60 bg-destructive/15 text-destructive"
                : locked
                  ? "border-border bg-muted text-muted-foreground line-through opacity-60"
                  : needsRepeat
                    ? "border-accent/50 bg-accent/10 text-foreground hover:border-accent"
                    : "border-border bg-background text-foreground hover:border-primary/40 hover:bg-primary/10")
            }
          >
            {r}
          </button>
        );
      })}
    </div>
  );
}

function SessionPage() {
  const router = useRouter();
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => setNow(new Date()), 30_000);
    return () => clearInterval(t);
  }, []);

  const fetchData = useServerFn(getSessionData);
  const pick = useServerFn(pickNextRoll);
  const record = useServerFn(recordPresentation);
  const review = useServerFn(submitReview);
  const persistAbsent = useServerFn(saveAbsentees);
  const saveTopicFn = useServerFn(setStudentTopic);


  const { data, refetch } = useQuery({
    queryKey: ["session-data"],
    queryFn: () => fetchData(),
  });

  const [stage, setStage] = useState<Stage>("absent");
  const [absent, setAbsent] = useState<number[]>([]);
  const [hydrated, setHydrated] = useState(false);
  const [spinning, setSpinning] = useState(false);
  const [revealed, setRevealed] = useState(false);
  const [selected, setSelected] = useState<{
    roll_no: number;
    name: string;
    topic: string | null;
    photo_url: string | null;
  } | null>(null);
  const [kind, setKind] = useState<"original" | "repeat">("original");
  const [presentationId, setPresentationId] = useState<string | null>(null);
  const [timerRunning, setTimerRunning] = useState(false);
  const [durationSeconds, setDurationSeconds] = useState(0);

  // Restore today's confirmed absentees so a refresh does not reset the session.
  useEffect(() => {
    if (!data || hydrated) return;
    setHydrated(true);
    if (data.absentConfirmed) {
      setAbsent(data.absent);
      setStage("wheel");
    }
  }, [data, hydrated]);

  const resolved = data
    ? resolveCurrentSession(data.timetable, now, data.overrideDay)
    : null;
  const entry = resolved?.status === "active" ? resolved.entry : null;

  const rolls = useMemo(
    () => (data?.students ?? []).map((s) => s.roll_no).sort((a, b) => a - b),
    [data],
  );
  const presented = new Set(data?.presentedRolls ?? []);
  const repeatRolls = new Set(data?.repeatQueue ?? []);
  const remaining = rolls.filter(
    (r) => !absent.includes(r) && (!presented.has(r) || repeatRolls.has(r)),
  ).length;

  const stateOf = useCallback(
    (roll: number): RollState => {
      if (selected?.roll_no === roll && revealed) return "selected";
      if (absent.includes(roll)) return "absent";
      if (presented.has(roll) && !repeatRolls.has(roll)) return "presented";
      return "available";
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [selected, revealed, absent, data?.presentedRolls, data?.repeatQueue],
  );

  const spin = useMutation({
    mutationFn: async () => pick({ data: { absent } }),
    onSuccess: async (result) => {
      if (!result.ok) {
        toast.error(result.reason);
        return;
      }
      setKind(result.kind);
      setRevealed(false);
      setSpinning(true);
      setSelected(result.student);
      setTimeout(async () => {
        setSpinning(false);
        setRevealed(true);
        const created = await record({
          data: {
            roll_no: result.student.roll_no,
            kind: result.kind,
            cycle: result.cycle,
            subject: entry?.subject ?? null,
            teacher: entry?.teacher ?? null,
            period: entry?.period ?? null,
          },
        });
        setPresentationId(created.id);
        setTimeout(() => {
          setStage("screen");
          setTimerRunning(true);
        }, 1800);
      }, 4400);
    },
    onError: () => toast.error("Could not select a roll number."),
  });

  const saveReview = useMutation({
    mutationFn: async (value: {
      grade: ReviewGrade;
      remarks: string;
      needsRepeat: boolean;
    }) =>

      review({
        data: {
          id: presentationId!,
          review_grade: value.grade,
          review: value.remarks,
          needs_repeat: value.needsRepeat,
          duration_seconds: durationSeconds,
        },
      }),
    onSuccess: async () => {
      toast.success("Review saved");
      setStage("wheel");
      setSelected(null);
      setRevealed(false);
      setPresentationId(null);
      setDurationSeconds(0);
      await refetch();
      router.invalidate();
    },
    onError: () => toast.error("Could not save the review."),
  });
  const saveTopic = useMutation({
    mutationFn: async (topic: string) =>
      saveTopicFn({
        data: {
          roll_no: selected!.roll_no,
          topic,
          presentation_id: presentationId,
        },
      }),
    onSuccess: async (result) => {
      setSelected((prev) => (prev ? { ...prev, topic: result.topic } : prev));
      toast.success("Topic saved");
      await refetch();
    },
    onError: () => toast.error("Could not save the topic."),
  });

  // Lets a teacher run a queued re-presentation immediately, skipping the wheel.
  const presentNow = useMutation({
    mutationFn: async (roll: number) => {
      const student = (data?.students ?? []).find((s) => s.roll_no === roll);
      const isRepeat = (data?.repeatQueue ?? []).includes(roll);
      const created = await record({
        data: {
          roll_no: roll,
          kind: isRepeat ? "repeat" : "original",
          cycle: data?.cycle ?? 1,
          subject: entry?.subject ?? null,
          teacher: entry?.teacher ?? null,
          period: entry?.period ?? null,
        },
      });
      return {
        id: created.id,
        isRepeat,
        student: {
          roll_no: roll,
          name: student?.name ?? `Roll ${roll}`,
          topic: student?.topic ?? null,
          photo_url: student?.photo_url ?? null,
        },
      };
    },
    onSuccess: (result) => {
      setKind(result.isRepeat ? "repeat" : "original");
      setSelected(result.student);
      setRevealed(true);
      setSpinning(false);
      setPresentationId(result.id);
      setStage("screen");
      setTimerRunning(true);
    },
    onError: () => toast.error("Could not start that presentation."),
  });




  if (!entry) {
    return (
      <main className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6">
        <div className="rounded-lg border border-border bg-card p-8 text-center shadow-[var(--shadow-card)]">
          <h1 className="text-lg font-semibold">
            No active presentation session at the moment.
          </h1>
          <p className="mt-2 text-sm text-muted-foreground">
            A session can only be conducted during a scheduled period.
          </p>
          <Button asChild variant="outline" className="mt-6">
            <Link to="/">Back to home</Link>
          </Button>
        </div>
      </main>
    );
  }

  return (
    <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-8 sm:py-8">
      <Link
        to="/"
        className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground"
      >
        <ArrowLeft className="h-4 w-4" /> Home
      </Link>

      <section className="mt-5 rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-6">
        <SessionMeta entry={entry} now={now} overrideDay={data?.overrideDay ?? null} compact />
      </section>

      <div className="mt-6 grid gap-5 md:grid-cols-2 lg:grid-cols-[320px_1fr] lg:gap-6">
        <aside className="space-y-5 md:order-2 lg:order-none">
          <div className="rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5">
            <h2 className="text-sm font-medium">Absent roll numbers</h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Tap the roll numbers of students who are absent today. Anyone who
              has already presented is struck out and cannot be marked absent.
            </p>
            <div className="mt-3 space-y-3">
              <div className="flex items-baseline justify-between gap-2">
                <p className="text-xs text-muted-foreground">
                  Tap a roll number to mark it absent; tap again to undo.
                </p>
                {absent.length > 0 ? (
                  <span className="shrink-0 text-xs tabular-nums text-muted-foreground">
                    {absent.length} marked
                  </span>
                ) : null}
              </div>
              <AbsenteeGrid
                rolls={rolls}
                students={data?.students ?? []}
                absent={absent}
                presented={presented}
                repeat={repeatRolls}
                disabled={stage !== "absent"}
                onToggle={(roll) =>
                  setAbsent((prev) =>
                    prev.includes(roll)
                      ? prev.filter((x) => x !== roll)
                      : [...prev, roll].sort((a, b) => a - b),
                  )
                }
              />
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-destructive/60 bg-destructive/15" />
                  marked absent
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 border border-border bg-muted" />
                  already presented ({presented.size})
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-sm border border-accent/50 bg-accent/10" />
                  needs re-presentation
                </span>
              </div>


              {stage === "absent" ? (
                <Button
                  className="w-full"
                  onClick={() => {
                    setStage("wheel");
                    void persistAbsent({ data: { absent } });
                  }}
                >
                  Confirm absentees
                </Button>
              ) : (
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => setStage("absent")}
                  disabled={stage !== "wheel"}
                >
                  Edit absentees
                </Button>
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-5">
            <dl className="space-y-3 text-sm">
              <div className="flex items-baseline justify-between">
                <dt className="text-muted-foreground">Remaining students</dt>
                <dd className="font-medium tabular-nums">{remaining}</dd>
              </div>
              <div className="flex items-baseline justify-between">
                <dt className="text-muted-foreground">Absent today</dt>
                <dd className="font-medium tabular-nums">{absent.length}</dd>
              </div>
              <div className="flex items-baseline justify-between">
                <dt className="text-muted-foreground">Presentation cycle</dt>
                <dd className="font-medium tabular-nums">{data?.cycle ?? 1}</dd>
              </div>
            </dl>
          </div>

          <RollList
            title="Presented"
            empty="Nobody has presented in this cycle yet."
            rows={data?.presentedStudents ?? []}
          />

          <RollList
            title="Re-presentations"
            empty="No student is marked for re-presentation."
            rows={data?.repeatStudents ?? []}
            action={(row) => (
              <Button
                size="sm"
                variant="outline"
                className="h-7 px-2 text-xs"
                disabled={
                  stage !== "wheel" ||
                  spinning ||
                  presentNow.isPending ||
                  absent.includes(row.roll_no)
                }
                onClick={() => presentNow.mutate(row.roll_no)}
              >
                Present now
              </Button>
            )}
          />
        </aside>

        <section className="rounded-lg border border-border bg-card p-4 shadow-[var(--shadow-card)] sm:p-6 md:order-1 lg:order-none">
          {stage === "absent" ? (
            <p className="py-24 text-center text-sm text-muted-foreground">
              Confirm the absent roll numbers to enable the presentation wheel.
            </p>
          ) : (
            <>
              <PresentationWheel
                rolls={rolls}
                stateOf={stateOf}
                target={selected?.roll_no ?? null}
                spinning={spinning}
                revealed={revealed}
              />
              {revealed && selected ? (
                <div className="mt-6 animate-fade-in text-center">
                  <p className="text-xl font-semibold">{selected.name}</p>
                  <p className="mt-1 text-sm text-muted-foreground">
                    {selected.topic || "Topic not provided"}
                  </p>
                  <p className="mt-3 text-xs uppercase tracking-wide text-muted-foreground">
                    Roll number
                  </p>
                  <p className="text-4xl font-semibold tabular-nums text-primary">
                    {selected.roll_no}
                  </p>
                </div>
              ) : (
                <div className="mt-6 flex justify-center">
                  <Button
                    size="lg"
                    disabled={spinning || spin.isPending || remaining === 0}
                    onClick={() => spin.mutate()}
                  >
                    {spinning ? "Spinning…" : "Spin the wheel"}
                  </Button>
                </div>
              )}
            </>
          )}
        </section>
      </div>

      {stage === "screen" && selected && (
        <PresentationScreen
          student={selected}
          subject={entry.subject}
          teacher={entry.teacher}
          period={entry.period}
          now={now}
          running={timerRunning}
          isRepeat={kind === "repeat"}
          onSaveTopic={(topic) => saveTopic.mutate(topic)}
          savingTopic={saveTopic.isPending}

          onComplete={(elapsedSeconds) => {
            setTimerRunning(false);
            setDurationSeconds(elapsedSeconds);
            setStage("review");
          }}
        />
      )}

      <Dialog open={stage === "review"}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Presentation review</DialogTitle>
          </DialogHeader>
          {selected && (
            <>
              <ReviewForm
                studentName={selected.name}
                rollNo={selected.roll_no}
                submitting={saveReview.isPending}
                onSubmit={(value) => saveReview.mutate(value)}
              />
              <Button
                variant="outline"
                className="w-full"
                disabled={saveReview.isPending}
                onClick={() => {
                  setDurationSeconds(0);
                  setTimerRunning(true);
                  setStage("screen");
                }}
              >
                <ArrowLeft className="mr-1.5 h-4 w-4" />
                Back to timer — restart {selected.name}
              </Button>
            </>
          )}
        </DialogContent>
      </Dialog>
    </main>
  );
}
