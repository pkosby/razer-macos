#pragma once
#include <napi.h>

/** Key presses, Razer USB devices coming and going, and time since the last input. */
void InitSystemEvents(Napi::Env env, Napi::Object exports);
