/**
 * A card the Coach put together itself (Coach v2 Phase 5): a title, parts
 * from the kit and up to two buttons. Every figure and every saving button's
 * words come from the server; this only draws them, scales the amounts to
 * the people counter, and keeps which choice is picked.
 * Spec: docs/superpowers/specs/2026-12-24-coach-v2-phase5-compose-remember-design.md
 */
import React, { useEffect, useRef, useState, type RefObject } from "react";
import {
  StyleSheet,
  useWindowDimensions,
  View,
  type ViewInstance,
} from "react-native";

import { InlineError } from "@/components/InlineError";
import {
  Button,
  Chart,
  ChoiceChips,
  Chip,
  KitText,
  ListRow,
  MacroBar,
  Picture,
  PictureChoice,
  Ring,
  Row,
  Section,
  Stack,
  Stat,
  Stepper,
} from "@/components/kit";
import { stackCardRow } from "@/components/kit/display-utils";
import { Spacing } from "@/constants/theme";
import type { ButtonShown } from "@/hooks/useComposedButtons";
import { useLocalToday } from "@/hooks/useLocalToday";
import { focusForScreenReader } from "@/lib/a11y-focus";
import {
  keepComposedPicks,
  readComposedPicks,
  type ComposedPicks,
} from "@/lib/composed-card-picks";
import {
  COMPOSED_MAX_PEOPLE,
  type ComposedButton,
  type ComposedCardBlock,
  type ComposedLeaf,
  type ComposedPart,
} from "@shared/schemas/composed-card";
import type { ComposedNeedsNow } from "@shared/schemas/composed-tap";
import { CardLine } from "./CardLine";
import {
  asOf,
  buttonNow,
  chartPoints,
  choiceFacts,
  dayName,
  leavesOf,
  LIST_ROWS_SHOWN,
  listRowWords,
  namedOnCard,
  needRowWords,
  optionNow,
  peopleMoved,
  UNITS,
  type CardNow,
  type ComposedTap,
} from "./composed-card-utils";

/** A tap, its button, and that button's view: the focus goes back to it. */
type OnTap = (
  tap: ComposedTap,
  button: ComposedButton,
  opener: RefObject<ViewInstance | null>,
) => void;

interface Props {
  block: ComposedCardBlock;
  picks: ComposedPicks;
  onPick: (next: ComposedPicks) => void;
  /** Absent: read-only, with no buttons. */
  onTap?: OnTap;
  /** What a saving button did; it is drawn on a read-only card too. */
  shown?: (button: ComposedButton, choice: number) => ButtonShown;
  /** Can't be used now: a question with an answer on its way. */
  isOff?: (button: ComposedButton) => boolean;
  /** The ingredients read again for the counter's people. */
  needsNow?: ComposedNeedsNow;
}

/** What every part reads from the card around it. */
interface CardState extends CardNow, Pick<Props, "onTap" | "shown" | "isOff"> {
  onChoice: (index: number) => void;
  onPeople: (people: number) => void;
}

/** `cardKey`: which card this is, so its picks outlive its row in the list. */
export function useComposedPicks(block: ComposedCardBlock, cardKey?: string) {
  const [picks, setPicks] = useState<ComposedPicks>(
    () =>
      readComposedPicks(cardKey) ?? { choice: 0, people: startPeople(block) },
  );
  const onPick = (next: ComposedPicks) => {
    keepComposedPicks(cardKey, next);
    setPicks(next);
  };
  return { picks, onPick };
}

export default function ComposedCard({
  block,
  picks,
  onPick,
  onTap,
  shown,
  isOff,
  needsNow,
}: Props) {
  const today = useLocalToday();
  const state: CardState = {
    card: block,
    today,
    ...picks,
    needsNow,
    onChoice: (choice) => onPick({ ...picks, choice }),
    onPeople: (people) => onPick({ ...picks, people }),
    onTap,
    shown,
    isOff,
  };
  const open = block.buttons.filter((b) => !usedLine(b, state));
  const age = asOf(block.date, today);
  return (
    <Section>
      <View
        accessible
        accessibilityRole="header"
        accessibilityLabel={age ? `${block.title}. ${age}` : block.title}
      >
        <KitText variant="title">{block.title}</KitText>
        {age ? <KitText variant="caption">{age}</KitText> : null}
      </View>
      <Stack gap="md">
        {block.parts.map((part, i) => (
          <Part key={i} part={part} state={state} />
        ))}
        {block.buttons.map((button) => (
          <ButtonNews
            key={newsKey(button, state)}
            button={button}
            state={state}
          />
        ))}
        {onTap && open.length > 0 ? (
          <View style={styles.buttons}>
            {open.map((button) => (
              <CardButton key={button.id} button={button} state={state} />
            ))}
          </View>
        ) : null}
      </Stack>
    </Section>
  );
}

function startPeople(block: ComposedCardBlock): number | null {
  const stepper = leavesOf(block.parts).find((p) => p.part === "stepper");
  return stepper?.part === "stepper" ? stepper.value : null;
}

const shownNow = (button: ComposedButton, state: CardState) =>
  state.shown?.(button, optionNow(button, state.choice));
const usedLine = (button: ComposedButton, state: CardState) =>
  shownNow(button, state)?.line ?? null;
/** Another pick is another save: its news is not this one's changing. */
const newsKey = (button: ComposedButton, state: CardState) =>
  `${button.id}:${optionNow(button, state.choice)}`;

/** What came of a saving button: its receipt in its place, or why not. */
function ButtonNews({
  button,
  state,
}: {
  button: ComposedButton;
  state: CardState;
}) {
  const news = shownNow(button, state);
  const line = news?.line ?? null;
  const told = state.onTap || news?.recent;
  const undone = told ? news?.undone : null;
  const error = told ? news?.error : null;
  // The button that was pressed is gone: a screen reader follows to the line
  // that took its place.
  const lineRef = useRef<ViewInstance>(null);
  const stage = line ? "used" : undone ? "undone" : "button";
  const before = useRef(stage);
  useEffect(() => {
    if (before.current === stage) return;
    before.current = stage;
    if (stage !== "button") focusForScreenReader(lineRef);
  }, [stage]);

  if (line) {
    return (
      <CardLine
        within
        icon="check"
        textRef={lineRef}
        text={line.receipt}
        error={line.error}
        button={
          line.onUndo && {
            label: "Undo",
            onPress: line.onUndo,
            disabled: line.undoing,
          }
        }
      />
    );
  }
  if (!undone && !error) return null;
  return (
    <View>
      {undone ? (
        <CardLine within icon="rotate-ccw" textRef={lineRef} text={undone} />
      ) : null}
      {error ? <InlineError message={error} onSecondary /> : null}
    </View>
  );
}

function CardButton({
  button,
  state,
  about,
}: {
  button: ComposedButton;
  state: CardState;
  /** What a row's short button is about, for screen readers. */
  about?: string;
}) {
  const { label, off } = buttonNow(button, state);
  const ref = useRef<ViewInstance>(null);
  return (
    <Button
      ref={ref}
      size="compact"
      variant={button.id === "main" ? "primary" : "outline"}
      onSecondary={button.id !== "main"}
      disabled={off || state.isOff?.(button)}
      loading={shownNow(button, state)?.saving}
      loadingText="Saving…"
      onPress={() =>
        state.onTap?.(
          {
            buttonId: button.id,
            choice: state.choice,
            people: state.people,
          },
          button,
          ref,
        )
      }
      accessibilityLabel={about ? `${label}, ${about}` : label}
      style={about ? undefined : styles.button}
    >
      {label}
    </Button>
  );
}

function Part({
  part,
  state,
  under,
  inRow,
}: {
  part: ComposedPart;
  state: CardState;
  /** The title of the section this is in. */
  under?: string;
  inRow?: boolean;
}) {
  const large = stackCardRow(useWindowDimensions().fontScale);
  if (!("parts" in part)) {
    return <Leaf part={part} state={state} under={under} inRow={inRow} />;
  }
  const beside = part.part === "row" && !large;
  const title = part.part === "section" ? part.title : under;
  const inside = part.parts.map((p, i) => {
    const child = (
      <Part
        key={i}
        part={p}
        state={state}
        under={title}
        inRow={beside || inRow}
      />
    );
    return beside ? (
      <View key={i} style={KEEPS_ITS_WIDTH.has(p.part) ? null : styles.share}>
        {child}
      </View>
    ) : (
      child
    );
  });
  if (part.part === "section") {
    return (
      <Section tone="plain" title={part.title}>
        {inside}
      </Section>
    );
  }
  // Three long chips don't fit side by side on a phone.
  return beside ? (
    <Row gap="md" wrap>
      {inside}
    </Row>
  ) : (
    <Stack>{inside}</Stack>
  );
}

const KEEPS_ITS_WIDTH = new Set<ComposedPart["part"]>([
  "chip",
  "image",
  "ring",
  "stepper",
]);

function Leaf({
  part,
  state,
  under,
  inRow,
}: {
  part: ComposedLeaf;
  state: CardState;
  under?: string;
  inRow?: boolean;
}) {
  switch (part.part) {
    case "text":
      return <KitText>{part.text}</KitText>;
    case "days":
      return (
        <KitText>
          {`${part.label}: ${part.dates.map((d) => dayName(d, state.today)).join(", ")}`}
        </KitText>
      );
    case "stat":
      return (
        <StatPart
          part={part}
          inRow={inRow}
          named={part.recipe?.title === under || namedOnCard(state.card)}
        />
      );
    case "ring": {
      const unit = UNITS[part.unit];
      return (
        <Ring
          label={part.label}
          value={part.value}
          goal={part.goal}
          unit={unit.shown}
          spokenUnit={unit.spoken}
        />
      );
    }
    case "chip":
      return (
        <View style={styles.chip}>
          <Chip variant="filled" label={part.text} />
        </View>
      );
    case "image":
      return (
        <Picture
          url={part.url}
          size={inRow ? "thumb" : "wide"}
          alt={part.alt}
        />
      );
    case "macro_bar":
      return (
        <Stack gap="xs">
          <KitText variant="caption">{part.label}</KitText>
          <MacroBar protein={part.protein} carbs={part.carbs} fat={part.fat} />
        </Stack>
      );
    case "chart": {
      const unit = UNITS[part.unit];
      return (
        <Chart
          label={part.label}
          points={chartPoints(part)}
          goal={part.goal}
          unit={unit.shown}
          spokenUnit={unit.spoken}
        />
      );
    }
    case "stepper":
      return <PeopleStepper state={state} inRow={inRow} />;
    case "list":
      return (
        <Rows>
          {part.rows.map((row, i) => {
            const words = listRowWords(row, state.today);
            const button = "button" in row ? row.button : undefined;
            const listRow = (
              <ListRow
                key={i}
                first={i === 0}
                {...words}
                pictureUrl={
                  row.kind === "recipe" ? row.recipe.imageUrl : undefined
                }
                action={
                  button && state.onTap && !usedLine(button, state) ? (
                    <CardButton
                      button={button}
                      state={state}
                      about={words.title}
                    />
                  ) : undefined
                }
              />
            );
            return button ? (
              <View key={i}>
                {listRow}
                <ButtonNews
                  key={newsKey(button, state)}
                  button={button}
                  state={state}
                />
              </View>
            ) : (
              listRow
            );
          })}
        </Rows>
      );
    case "needs": {
      const again = state.needsNow?.needs;
      const now =
        again &&
        again.people === state.people &&
        again.recipe.id === part.recipe.id &&
        again.recipe.source === part.recipe.source
          ? again
          : part;
      return (
        <Stack gap="xs">
          {part.recipe.title === state.card.title ||
          part.recipe.title === under ? null : (
            <KitText variant="caption">{part.recipe.title}</KitText>
          )}
          <Rows>
            {now.rows.map((row, i) => (
              <ListRow
                key={i}
                first={i === 0}
                {...needRowWords(row, now, state.people ?? now.people)}
                valueTone={row.state === "have" ? "good" : "plain"}
              />
            ))}
          </Rows>
        </Stack>
      );
    }
    case "choice":
      return (
        <PictureChoice
          label={under ?? state.card.title}
          options={part.options.map((o) => ({
            title: o.title,
            imageUrl: o.imageUrl,
            // What is to buy was counted for the server's number of people.
            facts: choiceFacts(
              peopleMoved(state.card, state.people, o)
                ? { ...o, toBuy: null }
                : o,
              part.facts,
            ),
          }))}
          selected={state.choice}
          onChange={state.onChoice}
        />
      );
    case "choice_chips":
      return (
        <Stack>
          {part.question === under ? null : <KitText>{part.question}</KitText>}
          <ChoiceChips
            label={part.question}
            choices={part.options.map((label, i) => ({
              value: String(i),
              label,
            }))}
            selected={String(state.choice)}
            onChange={(v) => state.onChoice(Number(v))}
          />
        </Stack>
      );
  }
}

function StatPart({
  part,
  inRow,
  named,
}: {
  part: Extract<ComposedLeaf, { part: "stat" }>;
  inRow?: boolean;
  /** The card already shows whose figure it is. */
  named: boolean;
}) {
  const unit = UNITS[part.unit];
  // A recipe's figure says whose it is.
  const whose = part.recipe
    ? `${part.recipe.title}, ${part.label}`
    : part.label;
  const stat = (
    <Stat
      label={part.recipe && !named ? whose : part.label}
      spokenLabel={whose}
      value={part.value}
      unit={part.of === undefined ? unit.shown : `of ${part.of} days`}
      spokenUnit={part.of === undefined ? unit.spoken : undefined}
      size={inRow ? "sm" : "lg"}
      tile={inRow}
    />
  );
  if (part.goal === undefined) return stat;
  const goal = (
    <Stat
      label="Your goal"
      value={part.goal}
      unit={unit.shown}
      spokenUnit={unit.spoken}
      size={inRow ? "sm" : "lg"}
      tile={inRow}
    />
  );
  return inRow ? (
    <Stack>
      {stat}
      {goal}
    </Stack>
  ) : (
    <Row wrap style={styles.numbersLevel}>
      <View style={styles.half}>{stat}</View>
      <View style={styles.half}>{goal}</View>
    </Row>
  );
}

const PEOPLE = "People eating";

function PeopleStepper({
  state,
  inRow,
}: {
  state: CardState;
  inRow?: boolean;
}) {
  if (state.people === null) return null;
  const label = (
    // The counter says it itself.
    <View
      accessibilityElementsHidden
      importantForAccessibility="no-hide-descendants"
    >
      <KitText variant={inRow ? "caption" : "body"}>{PEOPLE}</KitText>
    </View>
  );
  const stepper = (
    <Stepper
      label={PEOPLE}
      value={state.people}
      min={1}
      max={COMPOSED_MAX_PEOPLE}
      onChange={state.onPeople}
    />
  );
  return inRow ? (
    <Stack gap="none">
      {label}
      {stepper}
    </Stack>
  ) : (
    <Row spread wrap>
      {label}
      {stepper}
    </Row>
  );
}

/** A list's rows: the first few, then "Show all". */
function Rows({ children }: { children: React.ReactElement[] }) {
  const [all, setAll] = useState(false);
  const more = children.length > LIST_ROWS_SHOWN;
  return (
    <View>
      {more && !all ? children.slice(0, LIST_ROWS_SHOWN) : children}
      {more ? (
        <Button
          variant="ghost"
          size="compact"
          onSecondary
          expanded={all}
          onPress={() => setAll(!all)}
        >
          {all ? "Show fewer" : `Show all ${children.length}`}
        </Button>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  // The width a short figure needs, before it goes to the next line.
  share: { flex: 1, minWidth: 72 },
  // One label may wrap to two lines.
  numbersLevel: { alignItems: "flex-end" },
  half: { flexGrow: 1, flexBasis: "40%" },
  chip: { alignSelf: "flex-start" },
  // Side by side where both fit, else under each other.
  buttons: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  button: { flexGrow: 1 },
});
