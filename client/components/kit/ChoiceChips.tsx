import React from "react";
import { View } from "react-native";

import { Chip } from "@/components/Chip";
import { Row } from "./Layout";

export interface Choice<T extends string> {
  value: T;
  label: string;
  /** Read aloud instead of `label` ("Friday, December 25" for "Fri"). */
  spoken?: string;
}

interface ChoiceChipsProps<T extends string> {
  /** The question, read as the group's name ("Cooked in oil?"). */
  label: string;
  choices: Choice<T>[];
  selected: T | null;
  onChange: (next: T) => void;
}

/**
 * Pick one of a few answers, as chips. A radio group for screen readers;
 * today's Chip supplies the select fade and selection haptic.
 */
export function ChoiceChips<T extends string>({
  label,
  choices,
  selected,
  onChange,
}: ChoiceChipsProps<T>) {
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={label}>
      <Row wrap>
        {choices.map((c) => (
          <Chip
            key={c.value}
            label={c.label}
            accessibilityLabel={c.spoken}
            selected={selected === c.value}
            onPress={() => onChange(c.value)}
            accessibilityRole="radio"
          />
        ))}
      </Row>
    </View>
  );
}
