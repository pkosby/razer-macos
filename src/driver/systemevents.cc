#include "systemevents.h"

#include <ApplicationServices/ApplicationServices.h>
#include <IOKit/IOKitLib.h>
#include <IOKit/hidsystem/IOLLEvent.h>
#include <IOKit/hidsystem/ev_keymap.h>
#include <node_api.h>
#include <objc/message.h>
#include <objc/runtime.h>

#include <algorithm>
#include <functional>
#include <future>
#include <thread>

extern "C" void *objc_autoreleasePoolPush(void);
extern "C" void objc_autoreleasePoolPop(void *pool);

namespace {

const int RAZER_VENDOR_ID = 0x1532;
const int MEDIA_KEY_OFFSET = 0x1000; // media keys have their own numbering
const uint32_t FLAG = 1u << 16;      // the boolean sent along with a 16 bit code

/** A thread with a run loop that reports (code, flag) pairs to a JavaScript callback. */
class EventThread {
public:
    /** setup runs on the thread and returns whether it could be set up. */
    bool start(Napi::Env env, Napi::Function callback, std::function<bool(CFRunLoopRef)> setup, std::function<void()> teardown) {
        stop();
        napi_value name;
        napi_create_string_utf8(env, "razer-system-events", NAPI_AUTO_LENGTH, &name);
        if (napi_create_threadsafe_function(env, callback, nullptr, name, 0, 1, nullptr, nullptr, nullptr, callJs, &tsfn) != napi_ok) {
            tsfn = nullptr;
            return false;
        }
        napi_unref_threadsafe_function(env, tsfn); // never keep the application alive

        std::promise<bool> ready;
        std::future<bool> isReady = ready.get_future();
        thread = std::thread([this, setup, teardown, &ready]() {
            loop = CFRunLoopGetCurrent();
            const bool ok = setup(loop);
            ready.set_value(ok);
            if (ok) {
                CFRunLoopRun();
            }
            teardown();
        });
        if (!isReady.get()) {
            loop = nullptr;
            stop();
            return false;
        }
        return true;
    }

    void stop() {
        if (thread.joinable()) {
            if (loop != nullptr) {
                // as a block, so it also works when the loop is not running yet
                CFRunLoopRef current = loop;
                CFRunLoopPerformBlock(current, kCFRunLoopCommonModes, ^{ CFRunLoopStop(current); });
                CFRunLoopWakeUp(current);
            }
            thread.join();
        }
        loop = nullptr;
        if (tsfn != nullptr) {
            napi_release_threadsafe_function(tsfn, napi_tsfn_abort);
            tsfn = nullptr;
        }
    }

    void send(uint32_t code, bool flag) {
        const uintptr_t packed = (code & 0xFFFF) | (flag ? FLAG : 0);
        napi_call_threadsafe_function(tsfn, reinterpret_cast<void *>(packed), napi_tsfn_nonblocking);
    }

private:
    static void callJs(napi_env env, napi_value callback, void *, void *data) {
        if (env == nullptr || callback == nullptr) {
            return;
        }
        const uintptr_t packed = reinterpret_cast<uintptr_t>(data);
        napi_value undefined, args[2];
        napi_get_undefined(env, &undefined);
        napi_create_uint32(env, packed & 0xFFFF, &args[0]);
        napi_get_boolean(env, (packed & FLAG) != 0, &args[1]);
        napi_call_function(env, undefined, callback, 2, args, nullptr);
    }

    std::thread thread;
    CFRunLoopRef loop = nullptr;
    napi_threadsafe_function tsfn = nullptr;
};

EventThread keyThread;
CFMachPortRef keyTap = nullptr;
CFRunLoopSourceRef keySource = nullptr;

/** Modifiers only report that they changed, so look up whether this one is down now. */
bool isModifierDown(int64_t keycode, CGEventFlags flags) {
    switch (keycode) {
        case 54: return flags & NX_DEVICERCMDKEYMASK;
        case 55: return flags & NX_DEVICELCMDKEYMASK;
        case 56: return flags & NX_DEVICELSHIFTKEYMASK;
        case 58: return flags & NX_DEVICELALTKEYMASK;
        case 59: return flags & NX_DEVICELCTLKEYMASK;
        case 60: return flags & NX_DEVICERSHIFTKEYMASK;
        case 61: return flags & NX_DEVICERALTKEYMASK;
        case 62: return flags & NX_DEVICERCTLKEYMASK;
        case 63: return flags & kCGEventFlagMaskSecondaryFn;
        default: return true; // Caps Lock reports one change per press
    }
}

void onMediaKey(CGEventRef event) {
    Class eventClass = objc_getClass("NSEvent");
    if (eventClass == nullptr) {
        return;
    }
    void *pool = objc_autoreleasePoolPush();
    id nsEvent = reinterpret_cast<id (*)(Class, SEL, CGEventRef)>(objc_msgSend)(eventClass, sel_registerName("eventWithCGEvent:"), event);
    if (nsEvent != nullptr
        && reinterpret_cast<short (*)(id, SEL)>(objc_msgSend)(nsEvent, sel_registerName("subtype")) == NX_SUBTYPE_AUX_CONTROL_BUTTONS) {
        const long data = reinterpret_cast<long (*)(id, SEL)>(objc_msgSend)(nsEvent, sel_registerName("data1"));
        if (((data >> 8) & 0xFF) == NX_KEYDOWN) {
            keyThread.send(MEDIA_KEY_OFFSET + ((data >> 16) & 0xFF), data & 1);
        }
    }
    objc_autoreleasePoolPop(pool);
}

CGEventRef onKeyEvent(CGEventTapProxy, CGEventType type, CGEventRef event, void *) {
    if (type == kCGEventTapDisabledByTimeout || type == kCGEventTapDisabledByUserInput) {
        CGEventTapEnable(keyTap, true);
    } else if (type == kCGEventKeyDown) {
        keyThread.send(CGEventGetIntegerValueField(event, kCGKeyboardEventKeycode),
                       CGEventGetIntegerValueField(event, kCGKeyboardEventAutorepeat) != 0);
    } else if (type == kCGEventFlagsChanged) {
        const int64_t keycode = CGEventGetIntegerValueField(event, kCGKeyboardEventKeycode);
        if (isModifierDown(keycode, CGEventGetFlags(event))) {
            keyThread.send(keycode, false);
        }
    } else if (type == static_cast<CGEventType>(NX_SYSDEFINED)) {
        onMediaKey(event);
    }
    return event;
}

/** callback(keycode, isRepeat). Only listens: key presses never wait for this application. */
Napi::Value StartKeyListener(const Napi::CallbackInfo &info) {
    const bool started = keyThread.start(info.Env(), info[0].As<Napi::Function>(), [](CFRunLoopRef loop) {
        const CGEventMask mask = CGEventMaskBit(kCGEventKeyDown) | CGEventMaskBit(kCGEventFlagsChanged) | CGEventMaskBit(NX_SYSDEFINED);
        keyTap = CGEventTapCreate(kCGSessionEventTap, kCGTailAppendEventTap, kCGEventTapOptionListenOnly, mask, onKeyEvent, nullptr);
        if (keyTap == nullptr) {
            return false;
        }
        keySource = CFMachPortCreateRunLoopSource(nullptr, keyTap, 0);
        CFRunLoopAddSource(loop, keySource, kCFRunLoopCommonModes);
        CGEventTapEnable(keyTap, true);
        return CGEventTapIsEnabled(keyTap); // stays off without the permission to listen
    }, []() {
        if (keyTap != nullptr) {
            CFMachPortInvalidate(keyTap);
            CFRelease(keyTap);
            keyTap = nullptr;
        }
        if (keySource != nullptr) {
            CFRelease(keySource);
            keySource = nullptr;
        }
    });
    return Napi::Boolean::New(info.Env(), started);
}

void StopKeyListener(const Napi::CallbackInfo &) {
    keyThread.stop();
}

EventThread deviceThread;
IONotificationPortRef devicePort = nullptr;
io_iterator_t attachedDevices = 0;
io_iterator_t detachedDevices = 0;
bool reportDevices = false;

void onDevices(void *isAttached, io_iterator_t iterator) {
    io_service_t service;
    while ((service = IOIteratorNext(iterator))) {
        int productId = 0;
        CFTypeRef property = IORegistryEntryCreateCFProperty(service, CFSTR("idProduct"), kCFAllocatorDefault, 0);
        if (property != nullptr) {
            CFNumberGetValue(static_cast<CFNumberRef>(property), kCFNumberIntType, &productId);
            CFRelease(property);
        }
        IOObjectRelease(service);
        if (reportDevices) {
            deviceThread.send(productId, isAttached != nullptr);
        }
    }
}

CFMutableDictionaryRef razerDevices() {
    CFMutableDictionaryRef matching = IOServiceMatching("IOUSBHostDevice");
    CFNumberRef vendor = CFNumberCreate(nullptr, kCFNumberIntType, &RAZER_VENDOR_ID);
    CFDictionarySetValue(matching, CFSTR("idVendor"), vendor);
    CFRelease(vendor);
    return matching;
}

/** callback(productId, isAttached), for changes after the start. */
Napi::Value StartDeviceWatcher(const Napi::CallbackInfo &info) {
    const bool started = deviceThread.start(info.Env(), info[0].As<Napi::Function>(), [](CFRunLoopRef loop) {
        devicePort = IONotificationPortCreate(MACH_PORT_NULL);
        CFRunLoopAddSource(loop, IONotificationPortGetRunLoopSource(devicePort), kCFRunLoopCommonModes);
        void *attached = &attachedDevices;
        if (IOServiceAddMatchingNotification(devicePort, kIOFirstMatchNotification, razerDevices(), onDevices, attached, &attachedDevices) != KERN_SUCCESS
            || IOServiceAddMatchingNotification(devicePort, kIOTerminatedNotification, razerDevices(), onDevices, nullptr, &detachedDevices) != KERN_SUCCESS) {
            return false;
        }
        // the notifications are only armed once the present devices have been read
        reportDevices = false;
        onDevices(attached, attachedDevices);
        onDevices(nullptr, detachedDevices);
        reportDevices = true;
        return true;
    }, []() {
        for (io_iterator_t *iterator : {&attachedDevices, &detachedDevices}) {
            if (*iterator != 0) {
                IOObjectRelease(*iterator);
                *iterator = 0;
            }
        }
        if (devicePort != nullptr) {
            IONotificationPortDestroy(devicePort);
            devicePort = nullptr;
        }
    });
    return Napi::Boolean::New(info.Env(), started);
}

void StopDeviceWatcher(const Napi::CallbackInfo &) {
    deviceThread.stop();
}

/** Seconds since the last key press or, with true, since any input including the mouse. */
Napi::Value SecondsSinceLastInput(const Napi::CallbackInfo &info) {
    const CGEventSourceStateID source = kCGEventSourceStateHIDSystemState;
    const double seconds = info[0].ToBoolean().Value()
        ? CGEventSourceSecondsSinceLastEventType(source, kCGAnyInputEventType)
        : std::min(CGEventSourceSecondsSinceLastEventType(source, kCGEventKeyDown),
                   CGEventSourceSecondsSinceLastEventType(source, kCGEventFlagsChanged));
    return Napi::Number::New(info.Env(), seconds);
}

} // namespace

void InitSystemEvents(Napi::Env env, Napi::Object exports) {
    exports.Set("startKeyListener", Napi::Function::New(env, StartKeyListener));
    exports.Set("stopKeyListener", Napi::Function::New(env, StopKeyListener));
    exports.Set("startDeviceWatcher", Napi::Function::New(env, StartDeviceWatcher));
    exports.Set("stopDeviceWatcher", Napi::Function::New(env, StopDeviceWatcher));
    exports.Set("secondsSinceLastInput", Napi::Function::New(env, SecondsSinceLastInput));
}
