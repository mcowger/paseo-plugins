import type { PluginPopoverProps } from "@getpaseo/plugin/client";
import { useRef, useState } from "react";
import { Platform, Text, View } from "react-native";

export function HeightSlider({
  value,
  disabled,
  theme,
  onChange,
}: {
  value: number;
  disabled: boolean;
  theme: PluginPopoverProps["theme"];
  onChange(value: number): void;
}) {
  const [width, setWidth] = useState(0);
  const [draft, setDraft] = useState<number | null>(null);
  const gesture = useRef({ pageX: 0, locationX: 0, value });
  const current = draft ?? value;
  const position = (current - 16) / 224;
  const update = (locationX: number) => {
    const next = Math.round(
      16 + Math.max(0, Math.min(1, (locationX - 12) / Math.max(1, width - 24))) * 224,
    );
    gesture.current.value = next;
    setDraft(next);
  };
  return (
    <View style={{ gap: 4 }}>
      <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
        <Text style={{ color: theme.colors.foreground, fontSize: 13 }}>Vertical meter height</Text>
        <Text
          style={{
            color: theme.colors.foregroundMuted,
            fontSize: 13,
            fontVariant: ["tabular-nums"],
          }}
        >
          {current} px
        </Text>
      </View>
      <View
        accessible
        accessibilityRole="adjustable"
        accessibilityLabel="Vertical meter height"
        accessibilityValue={{ min: 16, max: 240, now: current, text: `${current} pixels` }}
        accessibilityState={{ disabled }}
        accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
        onAccessibilityAction={({ nativeEvent }) => {
          if (
            !disabled &&
            (nativeEvent.actionName === "increment" || nativeEvent.actionName === "decrement")
          ) {
            onChange(
              Math.max(
                16,
                Math.min(240, value + (nativeEvent.actionName === "increment" ? 1 : -1)),
              ),
            );
          }
        }}
        {...(Platform.OS === "web"
          ? {
              tabIndex: disabled ? (-1 as const) : (0 as const),
              "aria-valuemin": 16,
              "aria-valuemax": 240,
              "aria-valuenow": current,
              "aria-valuetext": `${current} pixels`,
              "aria-disabled": disabled,
              onKeyDown: (event: { key: string; preventDefault(): void }) => {
                if (disabled) return;
                const next =
                  event.key === "Home"
                    ? 16
                    : event.key === "End"
                      ? 240
                      : event.key === "ArrowRight" || event.key === "ArrowUp"
                        ? value + 1
                        : event.key === "ArrowLeft" || event.key === "ArrowDown"
                          ? value - 1
                          : null;
                if (next === null) return;
                event.preventDefault();
                onChange(Math.max(16, Math.min(240, next)));
              },
            }
          : {})}
        onLayout={({ nativeEvent }) => setWidth(nativeEvent.layout.width)}
        onStartShouldSetResponder={() => !disabled && width > 24}
        onResponderGrant={({ nativeEvent }) => {
          gesture.current = { pageX: nativeEvent.pageX, locationX: nativeEvent.locationX, value };
          update(nativeEvent.locationX);
        }}
        onResponderMove={({ nativeEvent }) =>
          update(gesture.current.locationX + nativeEvent.pageX - gesture.current.pageX)
        }
        onResponderRelease={() => {
          onChange(gesture.current.value);
          setDraft(null);
        }}
        onResponderTerminationRequest={() => false}
        onResponderTerminate={() => setDraft(null)}
        style={{
          height: 44,
          justifyContent: "center",
          paddingHorizontal: 12,
          opacity: disabled ? 0.5 : 1,
        }}
      >
        <View
          pointerEvents="none"
          style={{ height: 4, borderRadius: 2, backgroundColor: theme.colors.border }}
        >
          <View
            style={{
              width: `${position * 100}%`,
              height: 4,
              borderRadius: 2,
              backgroundColor: theme.colors.foregroundMuted,
            }}
          />
          <View
            style={{
              position: "absolute",
              left: `${position * 100}%`,
              marginLeft: -10,
              top: -8,
              width: 20,
              height: 20,
              borderRadius: 10,
              backgroundColor: theme.colors.foreground,
            }}
          />
        </View>
      </View>
    </View>
  );
}
