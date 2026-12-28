/**
 * Internal Kit Gallery (Coach v2, Phase 1). Every kit part in every state,
 * plus the named springs and haptics, so they can be judged on a real phone.
 * Reached from Settings in development and preview builds, or on a store
 * build after seven taps on the version block.
 */
import React, { useState } from "react";
import { Pressable, ScrollView, StyleSheet, View } from "react-native";
import Animated, {
  useAnimatedStyle,
  useSharedValue,
} from "react-native-reanimated";

import ComposedCard, {
  useComposedPicks,
} from "@/components/coach/blocks/ComposedCard";
import { ThemedText } from "@/components/ThemedText";
import { useTheme } from "@/hooks/useTheme";
import { useHeaderContentInset } from "@/hooks/useHeaderContentInset";
import { usePressFeel } from "@/hooks/usePressFeel";
import { useLocalToday } from "@/hooks/useLocalToday";
import { useBottomBudget } from "@/hooks/useBottomBudget";
import { BorderRadius, Spacing } from "@/constants/theme";
import type { KitHaptic, KitSpringName } from "@/constants/kit-motion";
import {
  Button,
  Chart,
  Chip,
  ChoiceChips,
  KitText,
  ListRow,
  Picture,
  PictureChoice,
  PortionRuler,
  Receipt,
  SkeletonCard,
  Slider,
  Stepper,
  CheckCircle,
  CountStepper,
  Heart,
  LineDrawing,
  ExpandCard,
  SlideToLog,
  WaitingLine,
  type SlideToLogState,
  StringSlider,
  type LineShape,
  Tabs,
  Toggle,
  MacroBar,
  Morph,
  Ring,
  RollingNumber,
  Row,
  Section,
  Stack,
  Stat,
  kitAnimate,
  useKitHaptics,
  useKitMotion,
} from "@/components/kit";
import {
  COMPOSED_CARD_OTHER_PARTS,
  COMPOSED_CARD_SAMPLES,
} from "@shared/constants/composed-card-samples";
import type { ComposedCardBlock } from "@shared/schemas/composed-card";

const SPRINGS: KitSpringName[] = ["snappy", "settle", "morph", "string"];
const AnimatedPressable = Animated.createAnimatedComponent(Pressable);
const HAPTICS: KitHaptic[] = [
  "tap",
  "detent",
  "confirm",
  "success",
  "warning",
  "error",
];

function GalleryButton({
  label,
  onPress,
}: {
  label: string;
  onPress: () => void;
}) {
  const { theme } = useTheme();
  const { animatedStyle, onPressIn, onPressOut } = usePressFeel();
  return (
    <AnimatedPressable
      onPress={onPress}
      onPressIn={onPressIn}
      onPressOut={onPressOut}
      accessibilityRole="button"
      accessibilityLabel={label}
      style={[
        styles.button,
        { backgroundColor: theme.backgroundTertiary },
        animatedStyle,
      ]}
    >
      <ThemedText type="small">{label}</ThemedText>
    </AnimatedPressable>
  );
}

function MotionLab() {
  const { theme } = useTheme();
  const { reducedMotion } = useKitMotion();
  const haptic = useKitHaptics();
  const x = useSharedValue(0);
  const [atEnd, setAtEnd] = useState(false);

  const run = (name: KitSpringName) => {
    const target = atEnd ? 0 : 1;
    setAtEnd(!atEnd);
    x.set(kitAnimate(target, name, reducedMotion));
  };

  const dotStyle = useAnimatedStyle(() => ({
    transform: [{ translateX: x.get() * 220 }],
  }));

  return (
    <Section title="Motion and haptics">
      <KitText variant="secondary">
        {reducedMotion
          ? "Reduce Motion is on: springs jump and haptics are off."
          : "Tap a spring to move the dot. Tap a haptic to feel it."}
      </KitText>
      <View style={[styles.track, { backgroundColor: theme.surface }]}>
        <Animated.View
          style={[styles.dot, { backgroundColor: theme.control }, dotStyle]}
        />
      </View>
      <Row wrap>
        {SPRINGS.map((s) => (
          <GalleryButton key={s} label={s} onPress={() => run(s)} />
        ))}
      </Row>
      <Row wrap>
        {HAPTICS.map((h) => (
          <GalleryButton key={h} label={h} onPress={() => haptic(h)} />
        ))}
      </Row>
    </Section>
  );
}

function NumbersLab() {
  const [left, setLeft] = useState(1170);
  const [servings, setServings] = useState(1.5);
  return (
    <Section title="Rolling numbers">
      <RollingNumber type="h1" value={left} spoken={`${left} calories left`} />
      <Row wrap>
        {[-540, -90, 90, 540].map((by) => (
          <GalleryButton
            key={by}
            label={by > 0 ? `+${by}` : `−${-by}`}
            onPress={() => setLeft(Math.max(0, left + by))}
          />
        ))}
      </Row>
      <RollingNumber type="h3" value={servings} decimals={1} />
      <Row wrap>
        <GalleryButton
          label="Less"
          onPress={() => setServings(Math.max(0, servings - 0.5))}
        />
        <GalleryButton
          label="More"
          onPress={() => setServings(servings + 0.5)}
        />
      </Row>
    </Section>
  );
}

function MorphLab() {
  const [open, setOpen] = useState(false);
  return (
    <Section title="Morph">
      <KitText variant="secondary">
        Tap the receipt to grow it into its card, and the card to fold it.
      </KitText>
      <Pressable
        onPress={() => setOpen(!open)}
        accessibilityRole="button"
        accessibilityState={{ expanded: open }}
        accessibilityLabel={
          open ? "Lunch card, tap to fold" : "Logged lunch, tap to open"
        }
      >
        <Morph stage={open ? "full" : "preview"}>
          {open ? (
            <Stack>
              <KitText variant="title">Chicken wrap</KitText>
              <Row>
                <Stat
                  label="Calories"
                  value={540}
                  unit="kcal"
                  spokenUnit="calories"
                />
                <Stat label="Protein" value={38} unit="g" spokenUnit="grams" />
              </Row>
              <MacroBar protein={38} carbs={52} fat={18} />
              <SkeletonCard label="More of the card" />
            </Stack>
          ) : (
            <Receipt
              action="Logged lunch"
              subject="Chicken wrap"
              detail="540 kcal"
            />
          )}
        </Morph>
      </Pressable>
    </Section>
  );
}

function FeedbackLab() {
  const [undone, setUndone] = useState(false);
  const [loading, setLoading] = useState(false);
  return (
    <Section title="Receipts, loading and buttons">
      <Receipt
        action="Logged lunch"
        subject="Chicken wrap"
        detail="540 kcal"
        spokenDetail="540 calories"
        onUndo={() => setUndone(true)}
        undone={undone}
      />
      <Receipt
        tone="info"
        action="Added to groceries"
        subject="Eggs, spinach"
      />
      <SkeletonCard label="Working out your lunch" tiles />
      <Row>
        <Button
          size="compact"
          variant="secondary"
          onPress={() => setUndone(false)}
        >
          Reset receipt
        </Button>
        <Button
          size="compact"
          loading={loading}
          onPress={() => {
            setLoading(true);
            setTimeout(() => setLoading(false), 1500);
          }}
        >
          Log it
        </Button>
      </Row>
    </Section>
  );
}

type Oil = "none" | "light" | "lots";

const MEALS = [
  { value: "breakfast", label: "Breakfast" },
  { value: "lunch", label: "Lunch" },
  { value: "dinner", label: "Dinner" },
];

/** The line's solid controls. */
function SolidControlsLab() {
  const [meal, setMeal] = useState("breakfast");
  const [people, setPeople] = useState(2);
  const [remind, setRemind] = useState(false);
  const [done, setDone] = useState(false);
  const [saved, setSaved] = useState(false);
  return (
    <Section title="Solid controls">
      <Tabs label="Meal" options={MEALS} value={meal} onChange={setMeal} />
      <Row spread>
        <KitText variant="secondary">People</KitText>
        <CountStepper
          label="People"
          value={people}
          min={1}
          max={12}
          onChange={setPeople}
        />
      </Row>
      <Toggle label="Remind me to cook" value={remind} onChange={setRemind} />
      <Toggle
        label="Save that fails"
        hint="Goes over, then back after a second"
        value={false}
        onChange={() =>
          new Promise<void>((_, reject) =>
            setTimeout(() => reject(new Error("offline")), 1000),
          )
        }
      />
      <Pressable
        accessibilityRole="checkbox"
        accessibilityLabel="Red lentils"
        accessibilityState={{ checked: done }}
        onPress={() => setDone(!done)}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Row spread>
          <KitText>Red lentils</KitText>
          <CheckCircle checked={done} />
        </Row>
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={saved ? "Remove from favourites" : "Save recipe"}
        onPress={() => setSaved(!saved)}
        style={{ minHeight: 44, justifyContent: "center" }}
      >
        <Row spread>
          <KitText>Lemon dal</KitText>
          <Heart saved={saved} />
        </Row>
      </Pressable>
    </Section>
  );
}

const DRAWINGS: LineShape[] = [
  "flat",
  "jar",
  "basket",
  "pan",
  "bowl",
  "receipt",
  "arrow",
  "tick",
];
const PORTION_WORDS: Record<number, string> = {
  0.5: "Half",
  1: "One",
  1.5: "1½",
  2: "Double",
};

const WAITS: { words: string; shape: LineShape }[] = [
  { words: "Looking in your pantry", shape: "jar" },
  { words: "Finding recipes", shape: "pan" },
  { words: "Adding up the day", shape: "receipt" },
];

const DAL = ["1 cup red lentils", "1 lemon", "2 cloves garlic", "1 tsp cumin"];
const LONG_LIST = Array.from({ length: 15 }, (_, i) => `Item ${i + 1}`);

/** The card that opens a part at a time, and what it does when things go wrong. */
function ExpandLab() {
  const [notes, setNotes] = useState<"failed" | "loading" | "ready">("failed");
  const lines = (items: string[]) => (
    <>
      {items.map((item, i) => (
        <ListRow key={item} title={item} first={i === 0} />
      ))}
    </>
  );
  return (
    <Section title="The expanding card">
      <ExpandCard
        title="Lemon dal with spinach and toasted cumin seeds"
        detail="35 min, 420 cal"
        picture={<Picture url={null} size="thumb" />}
        parts={[
          { id: "food", title: "Ingredients", count: "4", content: lines(DAL) },
          {
            id: "long",
            title: "A long list",
            count: "15",
            content: lines(LONG_LIST),
          },
          {
            id: "notes",
            title: "Notes",
            content: <ThemedText type="small">Better the next day.</ThemedText>,
            state: notes,
            onRetry: () => {
              setNotes("loading");
              setTimeout(() => setNotes("ready"), 1200);
            },
          },
        ]}
        actions={<Button size="compact">Cook this</Button>}
      />
      <ExpandCard
        title="Your new goals"
        detail="Open both to save"
        start={{ part: "now" }}
        needsSeen={["now", "next"]}
        parts={[
          { id: "now", title: "Protein", content: lines(["90 g to 110 g"]) },
          { id: "next", title: "Calories", content: lines(["1,900 to 1,950"]) },
        ]}
        actions={<Button size="compact">Save goals</Button>}
      />
    </Section>
  );
}

/** Logging by sliding, and what waiting looks like. */
function SlideLab() {
  const [log, setLog] = useState<SlideToLogState>("ready");
  const [failing, setFailing] = useState<SlideToLogState>("ready");
  const [wait, setWait] = useState(0);
  const save = (set: (s: SlideToLogState) => void, end: SlideToLogState) => {
    set("saving");
    setTimeout(() => set(end), 700);
  };
  return (
    <Section title="Slide to log">
      <SlideToLog
        state={log}
        onLog={() => save(setLog, "logged")}
        onUndo={() => setLog("ready")}
        accessibilityLabel="Log Greek yoghurt, 150 calories"
      />
      <SlideToLog
        state={failing}
        onLog={() => save(setFailing, "ready")}
        label="This one fails"
        accessibilityLabel="Log something that fails"
      />
      <SlideToLog
        state="logged"
        onLog={() => {}}
        accessibilityLabel="Log lentil soup, 320 calories"
      />
      <WaitingLine {...WAITS[wait]} />
      <Button size="compact" onPress={() => setWait((wait + 1) % WAITS.length)}>
        Next step
      </Button>
    </Section>
  );
}

/** The line that draws, and the line that bends. */
function LineLab() {
  const { theme } = useTheme();
  const [drawing, setDrawing] = useState(0);
  const [working, setWorking] = useState(true);
  const [portion, setPortion] = useState(1);
  const [protein, setProtein] = useState(110);
  return (
    <Section title="The line">
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`Next drawing, now ${DRAWINGS[drawing]}`}
        onPress={() => setDrawing((drawing + 1) % DRAWINGS.length)}
        style={{ alignItems: "center" }}
      >
        <LineDrawing
          shape={DRAWINGS[drawing]}
          running={working}
          width={180}
          strokeWidth={4}
        />
      </Pressable>
      <Row>
        <LineDrawing shape={DRAWINGS[drawing]} width={40} strokeWidth={2.4} />
        <LineDrawing
          shape={DRAWINGS[drawing]}
          width={40}
          strokeWidth={2.4}
          color={theme.text}
        />
      </Row>
      <Toggle label="Working" value={working} onChange={setWorking} />
      <StringSlider
        label="How much did you have?"
        value={portion}
        min={0.5}
        max={2}
        step={0.25}
        labels={(v) => PORTION_WORDS[v]}
        format={(v) => v.toFixed(2)}
        onChange={setPortion}
      />
      <StringSlider
        label="Daily protein target"
        value={protein}
        min={50}
        max={200}
        step={5}
        format={(v) => `${v} g`}
        onChange={setProtein}
      />
    </Section>
  );
}

function InputsLab() {
  const [protein, setProtein] = useState(110);
  const [cups, setCups] = useState(1.5);
  const [servings, setServings] = useState(2);
  const [oil, setOil] = useState<Oil | null>("light");
  const [remind, setRemind] = useState(true);
  return (
    <Section title="Inputs">
      <Slider
        label="Daily protein target"
        value={protein}
        min={50}
        max={200}
        step={5}
        format={(v) => `${v} g`}
        onChange={setProtein}
      />
      <PortionRuler
        label="How much did you have?"
        value={cups}
        min={0}
        max={4}
        step={0.25}
        majorEvery={4}
        format={(v) => `${v} ${v === 1 ? "cup" : "cups"}`}
        onChange={setCups}
      />
      <Row spread>
        <KitText variant="secondary">Servings</KitText>
        <Stepper
          label="Servings"
          value={servings}
          min={1}
          max={12}
          onChange={setServings}
        />
      </Row>
      <KitText variant="secondary">Cooked in oil?</KitText>
      <ChoiceChips
        label="Cooked in oil?"
        choices={[
          { value: "none", label: "No oil" },
          { value: "light", label: "Lightly" },
          { value: "lots", label: "A lot" },
        ]}
        selected={oil}
        onChange={setOil}
      />
      <Toggle
        label="Remind me at dinner"
        hint="A nudge at 6 pm if dinner isn't logged"
        value={remind}
        onChange={setRemind}
      />
    </Section>
  );
}

const WEEK = [
  ["Thu", "Thursday", 88],
  ["Fri", "Friday", 104],
  ["Sat", "Saturday", 12],
  ["Sun", "Sunday", null],
  ["Mon", "Monday", 0],
  ["Tue", "Tuesday", 133],
  ["Wed", "Wednesday", 68],
] as const;

const DINNERS = [
  ["Lemon salmon", "520", "38 g", "25 min", "2 items"],
  ["Bean chili", "480", "24 g", "50 min", "Nothing"],
  ["Mushroom and spinach pasta bake", "610", "21 g", "45 min", "1 item"],
].map(([title, calories, protein, time, buy]) => ({
  title,
  imageUrl: null,
  facts: [
    { label: "Calories", value: calories },
    { label: "Protein", value: protein },
    { label: "Time", value: time },
    { label: "To buy", value: buy },
  ],
}));

const DAY_MS = 24 * 60 * 60 * 1000;
const midnight = (iso: string) => Date.parse(`${iso}T00:00:00Z`);
const isoDay = (at: number) => new Date(at).toISOString().slice(0, 10);
const dayBefore = (iso: string) => isoDay(midnight(iso) - DAY_MS);

/** A sample with every date moved, as if the Coach had made it that day. */
function madeOn(card: ComposedCardBlock, date: string): ComposedCardBlock {
  const moved = midnight(date) - midnight(card.date);
  return JSON.parse(
    JSON.stringify(card).replace(/\d{4}-\d\d-\d\d/g, (iso) =>
      isoDay(midnight(iso) + moved),
    ),
  );
}

function SampleCard({ block }: { block: ComposedCardBlock }) {
  const picks = useComposedPicks(block);
  return <ComposedCard block={block} {...picks} onTap={() => {}} />;
}

function ComposedCardsLab() {
  const today = useLocalToday();
  const { TONIGHT, PROTEIN, SATURDAY, CHILI } = COMPOSED_CARD_SAMPLES;
  return (
    <>
      <KitText variant="secondary">
        Cards the Coach puts together. Their buttons do nothing here.
      </KitText>
      {[TONIGHT, PROTEIN, SATURDAY, CHILI, COMPOSED_CARD_OTHER_PARTS].map(
        (card) => (
          <SampleCard key={card.title} block={madeOn(card, today)} />
        ),
      )}
      <KitText variant="secondary">One from an earlier day:</KitText>
      <SampleCard block={madeOn(TONIGHT, dayBefore(today))} />
    </>
  );
}

function ComposedPartsLab() {
  const [two, setTwo] = useState(0);
  const [three, setThree] = useState(1);
  return (
    <>
      <Section title="Rows">
        <View>
          <ListRow first title="Spinach" value="Tomorrow" />
          <ListRow title="2 cans tomatoes" value="Need it" />
          <ListRow title="2 onions" value="Have it" valueTone="good" />
          <ListRow
            title="Chicken spinach pasta"
            detail="35 min · 610 cal a serving"
            spoken="Chicken spinach pasta, 35 minutes, 610 calories a serving"
            pictureUrl={null}
            action={
              <Button
                variant="outline"
                size="compact"
                onSecondary
                onPress={() => {}}
                accessibilityLabel="Open Chicken spinach pasta"
              >
                Open
              </Button>
            }
          />
        </View>
      </Section>

      <Section title="Charts">
        <Chart
          label="Protein by day"
          points={WEEK.map(([label, spoken, value]) => ({
            label,
            spoken,
            value,
          }))}
          goal={130}
          unit="g"
          spokenUnit="grams"
        />
        <Chart
          label="A low goal"
          points={WEEK.map(([label, spoken], i) => ({
            label,
            spoken,
            value: [10, 25, null, 130, 40, 0, 32][i],
          }))}
          goal={30}
          unit="g"
          spokenUnit="grams"
        />
        <Chart
          label="Every day over"
          points={WEEK.map(([label, spoken], i) => ({
            label,
            spoken,
            value: 2050 + i * 140,
          }))}
          goal={2000}
          unit="kcal"
          spokenUnit="calories"
        />
        <Chart
          label="Calories, four weeks"
          points={Array.from({ length: 28 }, (_, i) => ({
            label: `Dec ${i + 1}`,
            spoken: `December ${i + 1}`,
            value: i % 6 === 5 ? null : 1500 + ((i * 370) % 900),
          }))}
          goal={2000}
          unit="kcal"
          spokenUnit="calories"
        />
      </Section>

      <Section title="Pictures">
        <Picture url={null} alt="A recipe with no photo" />
        <PictureChoice
          label="Saturday dinner"
          options={DINNERS.slice(0, 2)}
          selected={two}
          onChange={setTwo}
        />
        <PictureChoice
          label="Sunday dinner"
          options={DINNERS}
          selected={three}
          onChange={setThree}
        />
      </Section>
    </>
  );
}

export default function KitGalleryScreen() {
  const { theme } = useTheme();
  const headerInset = useHeaderContentInset(Spacing.lg);
  const bottom = useBottomBudget();
  const [picked, setPicked] = useState("Lightly");

  return (
    <ScrollView
      style={{ backgroundColor: theme.backgroundRoot }}
      contentContainerStyle={[
        styles.content,
        { paddingTop: headerInset, paddingBottom: bottom },
      ]}
    >
      <Section title="Text">
        <KitText variant="title">Mango spinach smoothie</KitText>
        <KitText>Thick, bright and about 290 kcal.</KitText>
        <KitText variant="secondary">5 min · serves 1</KitText>
        <KitText variant="caption">Estimated from your photo</KitText>
      </Section>

      <Section title="Stats">
        <Stat
          label="Estimate"
          value={650}
          unit="kcal"
          spokenUnit="calories"
          size="lg"
          accent="calories"
        />
        <Row>
          <Stat
            tile
            label="Protein"
            value={38}
            unit="g"
            spokenUnit="grams"
            accent="protein"
          />
          <Stat
            tile
            label="Carbs"
            value={72}
            unit="g"
            spokenUnit="grams"
            accent="carbs"
          />
          <Stat
            tile
            label="Fat"
            value={21}
            unit="g"
            spokenUnit="grams"
            accent="fat"
          />
        </Row>
        <Stat label="Missing value" value={Number.NaN} unit="kcal" />
      </Section>

      <Section title="Rings">
        <Row spread>
          <Ring
            label="Calories"
            value={1350}
            goal={2000}
            unit="kcal"
            spokenUnit="calories"
          />
          <Ring
            label="At goal"
            value={2000}
            goal={2000}
            unit="kcal"
            spokenUnit="calories"
          />
          <Ring
            label="Over"
            value={2300}
            goal={2000}
            unit="kcal"
            spokenUnit="calories"
          />
        </Row>
        <Ring
          label="No goal set"
          value={500}
          goal={0}
          unit="g"
          spokenUnit="grams"
          size={72}
        />
      </Section>

      <Section title="Macro bar">
        <MacroBar protein={38} carbs={72} fat={21} />
        <MacroBar protein={0} carbs={0} fat={0} />
      </Section>

      <Section title="Chips">
        <KitText variant="secondary">Cooked in oil?</KitText>
        <View
          accessibilityRole="radiogroup"
          accessibilityLabel="Cooked in oil?"
        >
          <Row wrap>
            {["No oil", "Lightly", "A lot"].map((c) => (
              <Chip
                key={c}
                label={c}
                selected={picked === c}
                onPress={() => setPicked(c)}
                accessibilityRole="radio"
              />
            ))}
          </Row>
        </View>
        <Row wrap>
          <Chip label="Disabled" onPress={() => {}} disabled />
          <Chip label="Filled" variant="filled" onPress={() => {}} />
        </Row>
      </Section>

      <ComposedCardsLab />
      <ComposedPartsLab />

      <NumbersLab />
      <SolidControlsLab />
      <LineLab />
      <SlideLab />
      <ExpandLab />
      <InputsLab />

      <FeedbackLab />
      <MorphLab />

      <MotionLab />

      <Section title="Put together: a meal estimate">
        <Stack gap="md">
          <Row spread>
            <KitText variant="secondary">Chicken wrap and fries</KitText>
            <KitText variant="caption">likely 550 to 800</KitText>
          </Row>
          <Stat
            label="Estimate"
            value={650}
            unit="kcal"
            spokenUnit="calories"
            size="lg"
            accent="calories"
          />
          <MacroBar protein={38} carbs={72} fat={21} />
        </Stack>
      </Section>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  content: { paddingHorizontal: Spacing.lg, gap: Spacing.lg },
  button: {
    minHeight: 44,
    paddingHorizontal: Spacing.md,
    justifyContent: "center",
    borderRadius: BorderRadius.chip,
  },
  track: { height: 44, borderRadius: 22, justifyContent: "center", padding: 6 },
  dot: { width: 32, height: 32, borderRadius: 16 },
});
