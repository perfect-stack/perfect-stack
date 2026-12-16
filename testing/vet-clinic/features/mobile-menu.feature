Feature: Responsive Mobile Hamburger Accordion Menu
  As a mobile user accessing a Perfect-Stack application
  I want the menu bar to keep the application title inside the header and flip into a single-open hamburger accordion menu on narrow screens
  So that navigation and logout remain clear and usable on mobile devices

  @mobile-menu
  Scenario: Narrow viewport keeps application title inside header and flips to single-open hamburger accordion
    Given I set the browser viewport to 375 by 812
    When I navigate to "/"
    Then the mobile hamburger toggle should be visible
    And the application title "VET CLINIC" should stay inside the menu bar header
    And the mobile menu drawer should be closed

    When I click the mobile hamburger toggle
    Then the mobile menu drawer should be open
    And the logout button should be inside the mobile menu drawer

    When I click the mobile menu group "Admin"
    Then the mobile menu group "Admin" should be expanded
    And the mobile menu item "Species" should be visible

    When I click the mobile menu group "Meta"
    Then the mobile menu group "Meta" should be expanded
    And the mobile menu group "Admin" should be collapsed
    And the mobile menu item "Role" should be visible

    When I click the mobile menu item "Role"
    Then the URL should contain "/meta/role/search"
    And the mobile menu drawer should be closed

    When I click the mobile hamburger toggle
    And I click the single mobile menu link "Pets"
    Then the URL should contain "/data/Pet/search"
    And the mobile menu drawer should be closed

    When I set the browser viewport to 1280 by 720
    Then the mobile hamburger toggle should be hidden
    And the desktop menu "Meta" should be visible
