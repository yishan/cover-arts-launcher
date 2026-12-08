#ifndef DEMO_BSP_H
#define DEMO_BSP_H

/*
 * Stand-in for the AI Passport BSP button types (components/bsp/include/bsp_button.h).
 * A real play registers a bsp_btn_cb_t via bsp_button_init(), which runs on the
 * shared esp_timer task; that callback should only enqueue events to an input task
 * before calling launcher_contract_return_to_factory().
 */
typedef enum {
    BSP_BTN_UP = 0,
    BSP_BTN_DOWN,
    BSP_BTN_OK,
} bsp_btn_t;

typedef enum {
    BSP_BTN_PRESS = 0,
    BSP_BTN_CLICK,
    BSP_BTN_DOUBLE,
    BSP_BTN_LONG,
} bsp_btn_ev_t;

typedef void (*bsp_btn_cb_t)(bsp_btn_t btn, bsp_btn_ev_t ev, void *user);

typedef struct {
    bsp_btn_t btn;
    bsp_btn_ev_t event;
} bsp_input_t;

#endif
