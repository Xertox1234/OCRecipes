import React from "react";

// The package ships untransformed native source, so Vitest can't load it.

export const KeyboardAwareScrollView = ({
  children,
  testID,
}: {
  children?: React.ReactNode;
  testID?: string;
}) => React.createElement("div", { "data-testid": testID }, children);

export const KeyboardProvider = ({
  children,
}: {
  children?: React.ReactNode;
}) => React.createElement(React.Fragment, null, children);
