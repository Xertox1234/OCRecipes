import type { Ref } from "react";
import type { ScrollViewProps } from "react-native";
import {
  KeyboardAwareScrollView,
  KeyboardAwareScrollViewProps,
  KeyboardAwareScrollViewRef,
} from "react-native-keyboard-controller";

import { Spacing } from "@/constants/theme";

/**
 * KeyboardAwareScrollView wrapper for screens containing text inputs.
 * `ref` reaches the scroll view through the props spread (React 19).
 */
export function KeyboardAwareScrollViewCompat({
  children,
  keyboardShouldPersistTaps = "handled",
  ...props
}: KeyboardAwareScrollViewProps & { ref?: Ref<KeyboardAwareScrollViewRef> }) {
  return (
    <KeyboardAwareScrollView
      keyboardShouldPersistTaps={keyboardShouldPersistTaps}
      {...props}
    >
      {children}
    </KeyboardAwareScrollView>
  );
}

/**
 * `renderScrollComponent` for a list with a text field in it. Android draws the
 * app behind the keyboard, so a plain list leaves its last rows covered.
 */
export function renderKeyboardAwareScroll(props: ScrollViewProps) {
  return (
    <KeyboardAwareScrollViewCompat
      {...props}
      // Room for a line of help under the field. Measured from the text, which
      // iOS places higher than it is by the height of the field's label.
      bottomOffset={Spacing["4xl"] + Spacing["2xl"]}
    />
  );
}
