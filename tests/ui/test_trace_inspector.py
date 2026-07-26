import re

from playwright.sync_api import expect, sync_playwright

import trackio
from trackio import Run, Trace


def test_trace_inspector_annotations_persist(temp_dir):
    project = "test_trace_inspector"
    run = Run(url=None, project=project, client=None, name="agent-run", space_id=None)
    run.log(
        {
            "conversation": Trace(
                messages=[
                    {"role": "user", "content": "Please inspect this sentence."},
                    {
                        "role": "assistant",
                        "content": "",
                        "tool_calls": [
                            {
                                "id": "call-1",
                                "type": "function",
                                "function": {
                                    "name": "read",
                                    "arguments": {"path": "/tmp/example.txt"},
                                },
                            }
                        ],
                    },
                    {
                        "role": "tool",
                        "tool_call_id": "call-1",
                        "name": "read",
                        "content": "tool result text",
                    },
                    {"role": "assistant", "content": "Inspection complete."},
                ],
                metadata={"model": "test-model", "status": "settled"},
            )
        }
    )
    run.finish()

    app, _, _, full_url = trackio.show(
        project=project, block_thread=False, open_browser=False
    )

    try:
        with sync_playwright() as playwright:
            browser = playwright.chromium.launch()
            page = browser.new_page(viewport={"width": 1600, "height": 900})
            page.set_default_timeout(5000)
            page.goto(full_url)
            page.get_by_role("button", name="Traces", exact=True).click()

            expect(page.locator(".trace-list-item")).to_have_count(1)
            expect(page).to_have_url(re.compile(r".*[?&]trace=.*"))
            expect(page.locator(".message-card.role-user")).to_contain_text(
                "Please inspect this sentence."
            )
            expect(page.locator(".tool-card")).to_have_count(1)
            page.locator(".tool-card summary").click()
            expect(page.locator(".tool-body section").nth(0)).to_contain_text(
                "/tmp/example.txt"
            )
            expect(page.locator(".tool-body section").nth(1)).to_contain_text(
                "tool result text"
            )

            annotatable = page.locator(".message-card.role-user .annotatable-text")
            annotatable.evaluate(
                """element => {
                    const text = element.querySelector('span').firstChild;
                    const range = document.createRange();
                    range.setStart(text, 7);
                    range.setEnd(text, 14);
                    const selection = window.getSelection();
                    selection.removeAllRanges();
                    selection.addRange(range);
                    element.dispatchEvent(new PointerEvent('pointerup', { bubbles: true }));
                }"""
            )

            dialog = page.get_by_role("dialog", name="Add annotation")
            expect(dialog).to_be_visible()
            dialog.get_by_role("textbox", name="Note").fill("Review this phrase")
            dialog.get_by_role("combobox", name="Tags").fill("review, wording")
            dialog.get_by_role("button", name="Save").click()

            expect(page.locator(".annotation-highlight")).to_have_text("inspect")
            expect(page.locator(".annotation-card")).to_contain_text(
                "Review this phrase"
            )

            page.reload()
            expect(page.locator(".annotation-highlight")).to_have_text("inspect")
            page.locator(".annotation-highlight").click()
            expect(page.get_by_role("dialog", name="Edit annotation")).to_be_visible()

            browser.close()
    finally:
        trackio.delete_project(project, force=True)
        app.close()
